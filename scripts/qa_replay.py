"""Replay QA: this checkout's scoring code on the weather stored in the masters, against GBIF finds.

The stored scores cannot be the test: each day was scored by whatever code ran that night (on
1 Sep 2026 North Europe's stored porcini and the code of 16 Oct agree at r = 0.03). So the past
is scored again the way the nightly run on each day would have: species settings, curves,
priors and fits (_load_species_and_curves), 42-day lags, calculate_mushroom_score, the neighbour
region's blend and the spatial smoothing, one day at a time, as the fruiting GBM reads the run
date's normals and day of year.

Each sampled GBIF find (nearest place within 10 km, one per species, place and day) gets three
shares of scores below its own, ties counting half, so 0.5 is chance:
  where   the same day's scores at the other species' finds of its kingdom in the region: places
          people record fungi (or plants), so following observers earns nothing
  timing  the same place within 3 weeks either side of the find: the weather's timing
  season  the same place over the whole window: mostly the season curve
Timing and season again on calendar days (a shuffled-date control): the same place on days the
species is found around it in other years. There the forecast earns only what the season gives,
so timing minus its calendar is the weather's own share.
The same for the stored scores (compared with today's code on the place-days they have, a
species added in October having no stored September, and with each day's mean over the places
off both sides, as the stored scores step on the nights the code changed) and, with --against,
for another run's. Days the masters lack are filled from the days either side (up to 2).

Run from the checkout whose code is tested; for a branch, main first, the same day:
  python scripts/qa_replay.py --out ../qa/main
  python scripts/qa_replay.py --out ../qa/my-branch --against ../qa/main
--regions and --species narrow a run; --without drops parts of the score (fruiting_gbm brings
back the linear fit it replaced). Needs the masters the nightly upload keeps in
app_operation/backups/masters and a Python with LightGBM (the nightly scoring's, not backend/.venv).
"""

from __future__ import annotations

import argparse
import functools
import hashlib
import json
import runpy
import subprocess
import sys
import time
import warnings
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "scripts")]
import forecast_pipeline as fp  # noqa: E402  first: it loads LightGBM before pandas and pyarrow

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import pyarrow.parquet as pq  # noqa: E402
import requests  # noqa: E402
from scipy.spatial import cKDTree  # noqa: E402

import qa_gbif_scores as gbif  # noqa: E402
import score_history  # noqa: E402
from species_registry import (get_composites, get_empirical_taxon_map, get_range_taxon_map,  # noqa: E402
                              get_species_metadata)

CONFIGS = {
    "NE": "backend/EU/North_Europe/NE_Scoring.py",
    "SE": "backend/EU/South_Europe/SE_Scoring.py",
    "USE": "backend/US/USE/USE_Scoring.py",
    "USW": "backend/US/USW/USW_Scoring.py",
}
PARTS = ("fruiting_gbm", "fruiting", "habitat", "local_season", "phenology", "range_prior", "host_prior")
# Weather the masters lack on whole days (1 May, 22 May and 3 Jun 2026 in every region): read
# across such a hole, a day's lags would come from nothing. The nightly run no longer reads them.
WEATHER = ["Pressure (hPa)", "TotalPrecipitation_mm", "Humidity (%)", "Wind Speed (m/s)", "Temperature (C) Max",
           "Temperature (C) Min", "Temperature (C)", "Wind Speed Mean (kph)", "Rain Hours", "Snowfall (cm)",
           "Solar Radiation (Wh/m2)"]
GAP_DAYS = 2
INPUTS = [
    "Location_Id", "Date", "Latitude", "Longitude", "Elevation (m)", "Pressure (hPa)",
    "TotalPrecipitation_mm", "Humidity (%)", "Wind Speed (m/s)", "Temperature (C) Max",
    "Temperature (C) Min", "Temperature (C)", "Wind Speed Mean (kph)", "Rain Hours",
    "Snowfall (cm)", "Solar Radiation (Wh/m2)", "Rain Measured", "dist_m_water", "dist_m_sea",
    "climate_zone", "ph_level",
]
LAGS = ["Temperature (C)", "TotalPrecipitation_mm", "Pressure (hPa)", "Humidity (%)",
        "Wind Speed (m/s)", *fp.FRUITING_LAG_COLUMNS]
FINDS_CAP = 400          # finds per species and region, which bounds the places scored
MAX_KM = 10.0
NEIGHBOURS = 5           # the nightly smoothing reads each place's 5 nearest: score them too
CHUNK_DAYS = 14
TIMING_DAYS = 21
MIN_TIMING_DAYS = 15
MIN_FINDS = 30           # fewer and a species stays out of the report's tables
ABSENT_KM = 10.0         # where_absent: background spots this close to a find of the species are left out
CALENDAR_DRAWS = 20      # calendar days per find, from the species' CALENDAR_NEAREST finds
CALENDAR_NEAREST = 50    # within CALENDAR_KM in other years
CALENDAR_KM = 200.0
# Perennial brackets (qa_weather_skill.py's placebo): on the tree all year, logged on the same walks. A
# mushroom's timing read on their find days is what outings alone earn (people go out after rain).
PLACEBO, PLACEBO_KEYS = "placebo", [8068867, 2542395, 2549834, 10825597]


def on_day(params, day):
    """The settings as the nightly run on `day` had them: the GBM reads its run date's normals
    and day of year (its anchor), so a past day read with today's anchor is read in the wrong month."""
    return {s: {**p, "fruiting_gbm": {**p["fruiting_gbm"], "anchor": day}} if p.get("fruiting_gbm") else p
            for s, p in params.items()}


def _share(values, x, weights):
    """Weighted share of each column of `values` (n x k) below `x` (k), ties counting half; NaN left out."""
    w = weights[:, None] * np.isfinite(values)
    total = w.sum(axis=0)
    below = (w * (values < x)).sum(axis=0) + 0.5 * (w * (values == x)).sum(axis=0)
    out = np.full(len(x), np.nan)
    np.divide(below, total, out=out, where=total > 0)
    out[~np.isfinite(x)] = np.nan
    return out


def percentiles(matrix, rows, cols, background, weights):
    """where, timing and season (see the module docstring) for the finds at (rows, cols) of a
    place x day score matrix; `background` are rows, `weights` their number of finds."""
    x = matrix[rows, cols]
    where = _share(matrix[background][:, cols], x, np.asarray(weights, float))
    offsets = np.array([d for d in range(-TIMING_DAYS, TIMING_DAYS + 1) if d])
    around = cols[:, None] + offsets
    inside = (around >= 0) & (around < matrix.shape[1])
    window = np.where(inside, matrix[rows[:, None], np.clip(around, 0, matrix.shape[1] - 1)], np.nan).T
    timing = _share(window, x, np.ones(len(offsets)))
    timing[np.isfinite(window).sum(axis=0) < MIN_TIMING_DAYS] = np.nan
    season = matrix[rows].copy()
    season[np.arange(len(rows)), cols] = np.nan
    return where, timing, _share(season.T, x, np.ones(matrix.shape[1]))


def calendar_draws(finds, past, days, members):
    """Each find's calendar days: CALENDAR_DRAWS indices into `days`, each the day of year of one
    of its species' (a composite's: its members') CALENDAR_NEAREST nearest finds within CALENDAR_KM
    in other years, moved into the find's year; -1 outside the window or with no such finds."""
    day = pd.DatetimeIndex(days)
    past = past[~past.year.isin(day.year.unique())]
    rng = np.random.default_rng(0)
    out = np.full((len(finds), CALENDAR_DRAWS), -1)
    for species, mine in finds.groupby("species_id").groups.items():
        history = past[past.species.isin(members.get(species, [species]))]
        if history.empty:
            continue
        index = finds.index.get_indexer(mine)
        distance, near = cKDTree(gbif.unit_xyz(history.lat.to_numpy(), history.lon.to_numpy())).query(
            gbif.unit_xyz(finds.lat.to_numpy()[index], finds.lon.to_numpy()[index]),
            k=list(range(1, CALENDAR_NEAREST + 1)))
        count = (gbif.chord_to_km(distance) <= CALENDAR_KM).sum(axis=1)   # nearest first: a prefix
        pick = (rng.random((len(index), CALENDAR_DRAWS)) * count[:, None]).astype(int)
        doy = np.r_[history.Date.dt.dayofyear.to_numpy(), 1][near[np.arange(len(index))[:, None], pick]]
        year = pd.DatetimeIndex(finds.date.to_numpy()[index]).year.to_numpy() - 1970
        dates = year.astype("datetime64[Y]").astype("datetime64[D]")[:, None] + (doy - 1).astype("timedelta64[D]")
        cols = day.get_indexer(dates.ravel()).reshape(dates.shape)
        cols[count == 0] = -1
        out[index] = cols
    return out


def calendar_shares(matrix, rows, draws):
    """timing and season (as percentiles) on each find's calendar days, averaged over the draws."""
    shares = np.full((2, *draws.shape), np.nan)
    none = np.array([], int)
    for b in range(draws.shape[1]):
        ok = draws[:, b] >= 0
        shares[:, ok, b] = percentiles(matrix, rows[ok], draws[ok, b], none, none)[1:]
    counts = np.isfinite(shares).sum(axis=2)
    return np.divide(np.nansum(shares, axis=2), counts, out=np.full(counts.shape, np.nan), where=counts > 0)


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True).stdout.strip()


def load_config(region):
    return runpy.run_path(str(ROOT / CONFIGS[region]), run_name="qa_replay")["CONFIG"]


def settings(config, species, without):
    """The species settings as the nightly run loads them, narrowed to `species`, less `without`."""
    params, zone_curves = fp._load_species_and_curves(config)
    params = {s: p for s, p in params.items() if not species or s in species}
    for p in params.values():
        for part in without:
            p.pop(part, None)
    if "fruiting_gbm" in without and "fruiting" not in without:
        fp.attach_fruiting_models(params, config.region)  # the GBM had replaced the linear fit
    return params, zone_curves


def fill_gaps(inputs):
    """Each place's missing days, up to GAP_DAYS in a row, as the days either side interpolated
    (weather) or carried (the place's own columns); longer holes stay holes."""
    inputs = inputs.sort_values(["Location_Id", "Date"])
    locs, days = inputs.Location_Id.unique(), pd.date_range(inputs.Date.min(), inputs.Date.max())
    frame = inputs.set_index(["Location_Id", "Date"]).reindex(pd.MultiIndex.from_product([locs, days]))
    present = frame["Latitude"].notna().to_numpy().reshape(len(locs), len(days))
    position = np.broadcast_to(np.arange(len(days)), present.shape)
    before = np.maximum.accumulate(np.where(present, position, -1), axis=1)
    after = np.minimum.accumulate(np.where(present, position, len(days))[:, ::-1], axis=1)[:, ::-1]
    fill = ~present & (before >= 0) & (after < len(days)) & (after - before - 1 <= GAP_DAYS)
    rows, cols = np.nonzero(fill)
    b, a = before[rows, cols], after[rows, cols]
    share = (cols - b) / (a - b)
    for column in frame.columns:
        values = frame[column].to_numpy().reshape(len(locs), len(days)).copy()
        if column in WEATHER:
            start, end = values[rows, b].astype(float), values[rows, a].astype(float)
            values[rows, cols] = start + share * (end - start)
        else:
            values[rows, cols] = values[rows, b]
        frame[column] = values.reshape(-1)
    keep = (present | fill).reshape(-1)
    return frame[keep].rename_axis(["Location_Id", "Date"]).reset_index()


def read_days(master, columns, first, last, places=None):
    """The master's rows from `first` to `last`, its finished weeks (score_history) included, with those of
    `columns` it has: all places, or `places`."""
    filters = [("Date", ">=", first), ("Date", "<=", last)]
    if places is not None:
        filters.insert(0, ("Location_Id", "in", places))
    pieces = [pq.read_table(part, columns=[c for c in columns if c in pq.ParquetFile(part).schema_arrow.names],
                            filters=filters).to_pandas()
              for part in [*score_history.weeks(master).values(), master]]
    return pd.concat([p for p in pieces if len(p)] or pieces[-1:], ignore_index=True)


def places(masters, region, day):
    table = read_days(masters / f"{region}_weather_data.parquet", ["Location_Id", "Latitude", "Longitude"], day, day)
    return table.drop_duplicates("Location_Id").assign(region=region).reset_index(drop=True)


def gbif_taxa(cache, session=None):
    """Each species' GBIF taxon (with its kingdom), cached, and as `taxon_keys` every GBIF name the
    app counts as the species (the registry's), as its season curves and range priors do."""
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / "taxa.json"
    taxa = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    names = {**get_range_taxon_map(), **get_empirical_taxon_map()}
    added = [s for s in gbif.SPECIES if s not in taxa]   # species added since the cache was written
    for s in added:
        # The registry's first name where it has one (GBIF matches some, e.g. Pigface, only as a genus).
        key, name = (names.get(s) or [None])[0], gbif.SPECIES[s][1]
        session = session or requests.Session()
        found = gbif.gbif_get(session, f"species/{key}", {}) if key else gbif.gbif_get(session, "species/match", {"name": name})
        taxa[s] = {"query_name": name, "taxon_key": key or found.get("usageKey"), "matched_name": found.get("scientificName"),
                   "rank": found.get("rank"), "kingdom": found.get("kingdom")}
    if added:
        path.write_text(json.dumps(taxa, indent=1), encoding="utf-8")
    return {s: {**t, "taxon_keys": sorted(names.get(s) or [t["taxon_key"]])} for s, t in taxa.items()}


def gbif_finds(cache, start, end, species=()):
    """GBIF taxa and the window's finds of every species of `species`' kingdoms (default all): the
    others are the background `where` reads, however few species are scored. Cached by window and names."""
    session = requests.Session()
    session.headers["User-Agent"] = "fung.es replay QA"
    taxa = gbif_taxa(cache, session)
    kingdoms = {t.get("kingdom") for s, t in taxa.items() if not species or s in species}
    wanted = {s: t for s, t in taxa.items() if t.get("kingdom") in kingdoms}
    if any(t.get("kingdom") == "Fungi" for t in wanted.values()):
        taxa = {**taxa, PLACEBO: {"taxon_key": PLACEBO_KEYS[0], "taxon_keys": PLACEBO_KEYS, "kingdom": "Fungi"}}
        wanted[PLACEBO] = taxa[PLACEBO]
    names = json.dumps({s: t["taxon_keys"] for s, t in sorted(wanted.items())})
    finds_path = cache / f"finds_{start}_{end}_{hashlib.sha1(names.encode()).hexdigest()[:8]}.json"
    if not finds_path.exists():
        rows, _ = gbif.fetch_occurrences(session, wanted, start, end)
        finds_path.write_text(json.dumps(rows), encoding="utf-8")
    return pd.DataFrame(json.loads(finds_path.read_text(encoding="utf-8"))), taxa


def assign(finds, grid, taxa, cap=FINDS_CAP):
    """Each find to its nearest place (any region: the GBIF boxes are not the regions' lists), one
    per species, place and day, at most `cap` per species and region."""
    tree = cKDTree(gbif.unit_xyz(grid.Latitude.to_numpy(), grid.Longitude.to_numpy()))
    distance, index = tree.query(gbif.unit_xyz(finds.lat.to_numpy(), finds.lon.to_numpy()))
    finds = finds.assign(km=gbif.chord_to_km(distance), region=grid.region.to_numpy()[index],
                         loc=grid.Location_Id.to_numpy()[index])
    finds = finds[finds.km <= MAX_KM].drop_duplicates(["species_id", "date", "loc"])
    finds = finds.sample(frac=1, random_state=0).groupby(["species_id", "region"]).head(cap)
    return finds.assign(kingdom=finds.species_id.map(lambda s: taxa[s].get("kingdom"))).reset_index(drop=True)


def with_composites(finds):
    """Each composite's finds are its members' finds (one per place and day), marked so that they
    are never anyone's background and never counted twice in a pooled figure."""
    extra = [finds[(finds.region == region) & finds.species_id.isin(members)].assign(species_id=composite)
             for region in finds.region.unique() for composite, members in get_composites(region).items()]
    extra = pd.concat(extra, ignore_index=True).drop_duplicates(["species_id", "date", "loc"]) if extra else finds.iloc[:0]
    return pd.concat([finds.assign(composite=False), extra.assign(composite=True)], ignore_index=True)


def score_region(region, finds, grid, masters, species, without, days):
    """Today's scores and the stored ones at the finds' places, every day of the window."""
    config = load_config(region)
    params, zone_curves = settings(config, species, without)
    other = fp.NEIGHBOUR_REGION[region]
    neighbour = settings(replace(config, region=other, season_curves_env=f"{other}_SEASON_CURVES"),
                         species, without)
    columns = [f"{s}_score" for s in params]
    # A composite is the best of its members at each place and day, as the nightly run makes it;
    # only when every member is scored, or it would be a different layer.
    composites = {c: [f"{m}_score" for m in members] for c, members in get_composites(region).items()
                  if all(m in params for m in members)}

    own = grid[grid.region == region].reset_index(drop=True)
    xyz = gbif.unit_xyz(own.Latitude.to_numpy(), own.Longitude.to_numpy())
    targets = finds["loc"].unique()
    _, near = cKDTree(xyz).query(xyz[np.flatnonzero(own.Location_Id.isin(targets))], k=NEIGHBOURS)
    wanted = own.Location_Id.to_numpy()[np.unique(near)]
    print(f"{region}: {len(finds)} finds at {len(targets)} places, {len(wanted)} with their neighbours", flush=True)

    master = masters / f"{region}_weather_data.parquet"
    stored_columns = columns + [f"{c}_score" for c in composites]
    history = read_days(master, INPUTS + stored_columns, days[0] - pd.Timedelta(days=config.lag_days), days[-1],
                        list(wanted))
    history["Date"] = pd.to_datetime(history["Date"]).dt.normalize()
    history = history.drop_duplicates(["Location_Id", "Date"], keep="last").sort_values(["Location_Id", "Date"])
    stored = history.loc[history.Location_Id.isin(targets) & history.Date.isin(days),
                         ["Location_Id", "Date", *(c for c in stored_columns if c in history)]]
    inputs = fill_gaps(history[[c for c in INPUTS if c in history]])
    del history

    parts, started = [], time.time()
    for i in range(0, len(days), CHUNK_DAYS):
        chunk = days[i:i + CHUNK_DAYS]
        lookup = inputs[(inputs.Date >= chunk[0] - pd.Timedelta(days=config.lag_days)) & (inputs.Date <= chunk[-1])]
        frame = fp.compute_lag_features(lookup, LAGS, days=config.lag_days, target=lookup[lookup.Date >= chunk[0]])
        frame["forest_air_week"] = fp.forest_air.week(region, frame)   # for the cold floor, where it was kept
        scored = []
        for day in chunk:
            day_frame = fp.calculate_mushroom_score(frame[frame.Date == day].copy(), on_day(params, day), zone_curves)
            scored.append(fp.blend_neighbour_settings(day_frame, params, config,
                                                      neighbour=(on_day(neighbour[0], day), neighbour[1])))
        frame = fp.spatial_smooth_scores(pd.concat(scored), columns)
        frame[columns] = frame[columns].round(2)
        for composite, members in composites.items():
            frame[f"{composite}_score"] = frame[members].max(axis=1)
        parts.append(frame.loc[frame.Location_Id.isin(targets), ["Location_Id", "Date", *stored_columns]])
        print(f"  {region}: {chunk[0].date()}..{chunk[-1].date()} ({time.time() - started:.0f}s)", flush=True)
    return {"today": pd.concat(parts, ignore_index=True), "stored": stored}


def day_steps_off(values):
    """A place x day matrix less each day's mean over the places (days without any stay NaN)."""
    counts = np.isfinite(values).sum(axis=0)
    means = np.divide(np.nansum(values, axis=0), counts, out=np.full(values.shape[1], np.nan), where=counts > 0)
    return values - means


def evaluate(region, finds, tables, days, past=None):
    """One row per find and source: its score, where, timing and season (and the latter two on its
    calendar days, from `past`, other years' finds), for today's code, the
    stored scores, and today's code on the place-days the stored scores have ("today@stored"): a
    species added in October has no stored September, and its 3 weeks must be the same days on
    both sides. Every find is someone's background; species this run did not score get no rows."""
    place, day = pd.Index(finds["loc"].unique()), pd.DatetimeIndex(days)
    located = {"lat", "lon"} <= set(finds.columns)   # GBIF finds always are; test frames may not be
    spots = finds.groupby("loc")[["lat", "lon"]].mean() if located else None
    rows, cols = place.get_indexer(finds["loc"]), day.get_indexer(pd.to_datetime(finds.date))
    cells = {}
    for source, table in tables.items():
        pi, dj = place.get_indexer(table.Location_Id), day.get_indexer(table.Date)
        cells[source] = (pi >= 0) & (dj >= 0), pi, dj

    def matrix(source, column):
        keep, pi, dj = cells[source]
        values = np.full((len(place), len(day)), np.nan)
        if column in tables[source]:
            values[pi[keep], dj[keep]] = tables[source][column].to_numpy(float)[keep]
        return values

    composite = finds["composite"].to_numpy(bool) if "composite" in finds else np.zeros(len(finds), bool)
    members = get_composites(region) if composite.any() else {}
    calendar = (calendar_draws(finds, past, days, members) if located and past is not None
                else np.full((len(finds), CALENDAR_DRAWS), -1))
    brackets, none = np.flatnonzero(finds.species_id.to_numpy() == PLACEBO), np.array([], int)
    out = []
    for species, mine in finds.groupby("species_id").groups.items():
        column = f"{species}_score"
        if column not in tables["today"]:
            continue
        today, stored = matrix("today", column), matrix("stored", column)
        kingdom = finds.kingdom[mine[0]]
        own = {species, *members.get(species, ())}
        others = finds.loc[(finds.kingdom == kingdom) & ~composite & ~finds.species_id.isin([*own, PLACEBO]),
                           "loc"].value_counts()
        index = finds.index.get_indexer(mine)
        r, c = rows[index], cols[index]
        # In a broad flush the species also stands at many of the other species' spots, and those
        # are not misses: `where_absent` keeps only background spots with no find of the species
        # within ABSENT_KM in the window.
        absent = others
        if located:
            tree = cKDTree(gbif.unit_xyz(finds.lat.to_numpy()[index], finds.lon.to_numpy()[index]))
            distance, _ = tree.query(gbif.unit_xyz(spots.lat.reindex(others.index).to_numpy(),
                                                   spots.lon.reindex(others.index).to_numpy()))
            absent = others[gbif.chord_to_km(distance) > ABSENT_KM]
        # Against the stored scores, each day's mean over the places comes off both sides: the
        # stored scores step on the nights the code changed (winter chanterelle North Europe -1.0
        # on 12 Oct), and read as timing those steps are the code's, not the weather's.
        for source, values in (("today", today), ("stored", day_steps_off(stored)),
                               ("today@stored", day_steps_off(np.where(np.isfinite(stored), today, np.nan)))):
            where, timing, season = percentiles(values, r, c, place.get_indexer(others.index), others.to_numpy())
            where_absent = percentiles(values, r, c, place.get_indexer(absent.index), absent.to_numpy())[0]
            timing_calendar, season_calendar = calendar_shares(values, r, calendar[index])
            placebo = percentiles(values, rows[brackets], cols[brackets], none, none)[1]
            placebo = placebo[np.isfinite(placebo)]
            out.append(pd.DataFrame({
                "region": region, "species": species, "kingdom": kingdom, "composite": bool(composite[index[0]]),
                "source": source,
                "date": finds.date.to_numpy()[index], "loc": finds["loc"].to_numpy()[index],
                **({"lat": finds.lat.to_numpy()[index], "lon": finds.lon.to_numpy()[index]} if located else {}),
                "score": values[r, c], "where": where, "where_absent": where_absent,
                "timing": timing, "season": season,
                "timing_calendar": timing_calendar, "season_calendar": season_calendar,
                # the species' timing on the brackets' find days (mean, its standard error, how many)
                "placebo": placebo.mean() if len(placebo) else np.nan,
                "placebo_se": placebo.std(ddof=1) / np.sqrt(len(placebo)) if len(placebo) > 1 else np.nan,
                "placebo_n": len(placebo)}))
    return pd.concat(out, ignore_index=True)


def summarise(results, reference):
    """Per region, kingdom ('all Fungi', 'all Plantae') and species: finds scored and the mean
    where/timing/season of today's code; and today minus `reference` ('stored' or 'against') on
    the finds both scored, today's read on the stored scores' place-days against 'stored'."""
    key = ["region", "species", "date", "loc"]
    results = results.assign(composite=results.get("composite", False)).fillna({"composite": False})
    today = results[(results.source == "today") & np.isfinite(results.score)]
    today = today.assign(beyond=today.timing - today.timing_calendar, net=today.timing - today.placebo)
    mine = results[results.source == ("today@stored" if reference == "stored" else "today")]
    paired = mine.merge(results[results.source == reference], on=key, suffixes=("", "_ref"))
    paired = paired[np.isfinite(paired.score) & np.isfinite(paired.score_ref)]
    paired = paired.assign(d_where=paired["where"] - paired.where_ref, d_timing=paired.timing - paired.timing_ref)
    out = []
    for group in (["region", "kingdom"], ["region", "species"]):
        # A composite's finds are its members' again: they stay out of the kingdom's pooled figure.
        mine = today[~today.composite.astype(bool)] if "kingdom" in group else today
        pairs = paired[~paired.composite.astype(bool)] if "kingdom" in group else paired
        means = mine.groupby(group)[["where", "timing", "season", "timing_calendar", "season_calendar", "beyond",
                                     "net"]].mean()
        means = means.join(mine.groupby(group).size().rename("n"))
        means["beyond_ci"] = 1.96 * mine.groupby(group).beyond.sem()
        # per species-region: both standard errors (the placebo's is one value per species and region)
        means["net_ci"] = 1.96 * np.sqrt(mine.groupby(group).timing.sem() ** 2 + mine.groupby(group).placebo_se.mean() ** 2)
        deltas = pairs.groupby(group)[["d_where", "d_timing"]].mean().join(pairs.groupby(group).size().rename("paired"))
        out.append(means.join(deltas).reset_index())
    summary = pd.concat(out, ignore_index=True)
    pooled = summary.species.isna()
    summary.loc[pooled, "species"] = "all " + summary.kingdom[pooled].fillna("other")
    summary["paired"] = summary.paired.fillna(0).astype(int)
    return summary.drop(columns="kingdom").sort_values(["region", "n"], ascending=[True, False])


def number(value, sign=False):
    return "–" if pd.isna(value) else f"{value:+.2f}" if sign else f"{value:.2f}"


def write_report(path, summary, meta):
    names = {s: c["name"] for s, c in get_species_metadata().items()}
    reference = (f"`{meta['against']}`, on the finds both scored" if meta["against"] else
                 "the stored scores, on the finds and place-days they have, each day's mean off both")
    lines = [
        f"# Replay QA, {meta['start']} to {meta['end']}", "",
        f"Code: `{meta['branch']}` at `{meta['commit']}`{' (uncommitted changes)' if meta['dirty'] else ''}"
        + (f", without {', '.join(meta['without'])}" if meta["without"] else "")
        + f". Weather: the masters as of {meta['masters_date']}. Δ: today minus {reference}.",
        "",
        "Shares of scores below the find's, ties half; 0.5 is chance. **where**: the same day at the other "
        "species' finds of its kingdom (fungi or plants) in the region. **timing**: the same place, 3 weeks "
        "either side. **season**: the same place, the whole window.",
        "",
        "**cal.**: the same on calendar days, days the species is found near the place in other years (a "
        "shuffled-date control): what the season alone earns. **beyond cal.**: timing minus its calendar, "
        "the weather's own share, with a 95% interval over finds. Fungi only (the history is the fruiting "
        "fits' finds). **net of brackets**: timing minus the same score's timing on the find days of perennial "
        "brackets (on the tree all year, logged on the same walks), i.e. what people going out after rain "
        "earns alone; 95% interval from both.",
        "",
        "Caveats: GBIF plant records include flowering and fruiting plants, not only the stage people "
        f"forage. The years of finds the models learned from: fruiting fits {meta['trained'].get('fruiting_fit')}, "
        f"GBM {meta['trained'].get('fruiting_gbm')}, habitat factor {meta['trained'].get('habitat_factor')}; "
        "where that includes this year, its numbers flatter them a little. The stored scores are each night's model.",
        "",
    ]
    for region in meta["regions"]:
        mine = summary[summary.region == region]
        pooled = mine.species.str.startswith("all ")
        rows = pd.concat([mine[pooled], mine[~pooled & (mine.n >= MIN_FINDS)]])
        lines += [f"## {region} ({meta['seconds'].get(region, 0) // 60} min)", "",
                  "| | finds | where | timing | cal. | beyond cal. | net of brackets | season | cal. | Δ where | Δ timing | paired |",
                  "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
        for r in rows.itertuples():
            label = f"**{r.species}**" if r.species.startswith("all ") else names.get(r.species, r.species)
            beyond = number(r.beyond, True) + ("" if pd.isna(r.beyond_ci) else f" ± {r.beyond_ci:.2f}")
            net = number(r.net, True) + ("" if pd.isna(r.net_ci) or r.species.startswith("all ") else f" ± {r.net_ci:.2f}")
            lines.append(f"| {label} | {r.n} | {number(r.where)} | {number(r.timing)} | {number(r.timing_calendar)} | "
                         f"{beyond} | {net} | {number(r.season)} | {number(r.season_calendar)} | "
                         f"{number(r.d_where, True)} | {number(r.d_timing, True)} | {r.paired} |")
        lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--against", type=Path, help="another run's --out, e.g. main's for a branch")
    parser.add_argument("--regions", default=",".join(CONFIGS))
    parser.add_argument("--species", default="", help="comma-separated ids; default all")
    parser.add_argument("--without", default="", help=f"comma-separated parts of {', '.join(PARTS)}")
    parser.add_argument("--start", help="default: the masters' first day + the lag days")
    parser.add_argument("--end", help="default: yesterday")
    parser.add_argument("--cap", type=int, default=FINDS_CAP, help="finds per species and region (bounds the places scored)")
    parser.add_argument("--masters", type=Path, default=ROOT.parent / "backups" / "masters")
    parser.add_argument("--cache", type=Path, default=ROOT.parent / "qa" / "gbif")
    parser.add_argument("--calendar", type=Path, default=ROOT.parent / "era5_training" / "finds_2016_2026.parquet",
                        help="other years' finds for the calendar control (the fruiting fits' finds)")
    args = parser.parse_args()
    regions = args.regions.split(",")
    species = {s for s in args.species.split(",") if s}
    without = [p for p in args.without.split(",") if p]
    if set(without) - set(PARTS):
        parser.error(f"--without takes {', '.join(PARTS)}")
    if fp.lgb is None:
        raise SystemExit("No LightGBM here: GBM species would be scored with their linear fit. "
                         "Use the Python the nightly scoring runs with.")
    fp.load_dotenv(ROOT / ".env")
    fp.load_dotenv(ROOT / ".env.secret")
    # The blend reads both regions' place lists from R2 on every call: once per run is enough.
    fp._load_coords_any = functools.lru_cache(maxsize=None)(fp._load_coords_any)
    warnings.filterwarnings("ignore", category=pd.errors.PerformanceWarning)  # lag columns, one at a time
    branch = git("rev-parse", "--abbrev-ref", "HEAD")
    out = args.out or ROOT.parent / "qa" / f"{branch.replace('/', '-')}-{date.today()}"
    out.mkdir(parents=True, exist_ok=True)

    other = json.loads((args.against / "metadata.json").read_text(encoding="utf-8")) if args.against else {}
    if not args.start and not other:
        first = max(score_history.first_day(score_history.parts(args.masters / f"{r}_weather_data.parquet")[0])
                    for r in regions)
        args.start = (pd.Timestamp(first) + pd.Timedelta(days=load_config(regions[0]).lag_days)).date().isoformat()
    start = args.start or other["start"]
    end = args.end or other.get("end") or (date.today() - timedelta(days=1)).isoformat()
    days = pd.date_range(start, end)

    finds, taxa = gbif_finds(args.cache, start, end, species)
    finds = finds[finds.date.between(start, end)]
    grid = pd.concat([places(args.masters, r, days[-1]) for r in CONFIGS], ignore_index=True)
    finds = with_composites(assign(finds, grid, taxa, args.cap))
    past = None
    if args.calendar.exists():
        past = pd.read_parquet(args.calendar, columns=["species", "Location_Id", "Date", "year"])
        lat_lon = past.Location_Id.str.rsplit("_", n=2, expand=True).astype({1: float, 2: float})
        past = past.assign(lat=lat_lon[1], lon=lat_lon[2])
    else:
        print(f"No {args.calendar}: no calendar control", flush=True)
    results, seconds = [], {}
    for region in regions:
        started = time.time()
        mine = finds[finds.region == region].reset_index(drop=True)
        tables = score_region(region, mine, grid, args.masters, species, without, days)
        tables["today"].to_parquet(out / f"scores_{region}.parquet")   # qa_season_auc.py reads them from here
        rows = evaluate(region, mine, tables, days, past)
        rows.to_csv(out / f"finds_{region}.csv", index=False)
        results.append(rows)
        seconds[region] = round(time.time() - started)
        print(f"{region}: done in {seconds[region]}s", flush=True)

    results = pd.concat(results, ignore_index=True)
    reference = "stored"
    if args.against:
        theirs = pd.concat([pd.read_csv(args.against / f"finds_{r}.csv", dtype={"loc": str, "date": str}) for r in regions
                            if (args.against / f"finds_{r}.csv").exists()], ignore_index=True)
        results = pd.concat([results, theirs[theirs.source == "today"].assign(source="against")], ignore_index=True)
        reference = "against"
    summary = summarise(results, reference)
    summary.to_csv(out / "summary.csv", index=False)
    generated = ROOT / "backend" / "generated"
    meta = {
        "start": start, "end": end, "regions": regions, "species": sorted(species), "without": without,
        "branch": branch, "commit": git("rev-parse", "--short", "HEAD"), "dirty": bool(git("status", "--porcelain")),
        "against": str(args.against) if args.against else None, "seconds": seconds,
        "calendar": str(args.calendar) if past is not None else None,
        "masters_date": date.fromtimestamp((args.masters / f"{regions[0]}_weather_data.parquet").stat().st_mtime).isoformat(),
        "finds": {r: int((finds.region == r).sum()) for r in regions},
        "trained": {name: json.loads((generated / f"{name}.json").read_text(encoding="utf-8")).get("trained")
                    for name in ("fruiting_fit", "fruiting_gbm", "habitat_factor")},
    }
    (out / "metadata.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    write_report(out / "report.md", summary, meta)
    print(f"Report: {out / 'report.md'}")


if __name__ == "__main__":
    main()
