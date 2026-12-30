"""Hourly weather at our points from free model files, for the crop forecasts to come.

Each night this takes the newest complete run of each model in hourly_sources, reads only
the fields we use, samples them at the region's points and writes one parquet: every hour
from the first model's run start to 7 days ahead, each from the finest model that reaches
it. Passed hours move into daily past files, so an hourly history builds up from the first
night: the short-range forecast, as Earth's master keeps its day-0 forecast, until measured
weather replaces it.

Under HOURLY_WEATHER_DIR (default app_operation/hourly_weather): <REGION>/forecast/<run>.parquet,
only the newest, which the next night rolls into the past, and <REGION>/past/<YYYY-MM-DD>.parquet,
each hour at each point once, kept for good on R2 under hourly_weather/ and here only the newest day.
Downloads stay two days in cache/, so a continent's second region reads the first one's.
"""
from __future__ import annotations

import bz2
import hashlib
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np
import pandas as pd
import requests
from requests.adapters import HTTPAdapter
from scipy.spatial import cKDTree
from urllib3.util.retry import Retry

import r2
from era5_normals import CONTINENT
from hourly_sources import SOURCES, WORKERS

HOURS = 168
HOUR = pd.Timedelta(hours=1)
VARS = ("t2m_c", "ground_m", "td2m_c", "precip_mm", "wind10_kmh", "gust_kmh", "swdown_wm2", "cloud_pct", "soil_c")
DECIMALS = {"t2m_c": 1, "ground_m": 0, "td2m_c": 1, "precip_mm": 2, "wind10_kmh": 1, "gust_kmh": 0, "swdown_wm2": 0,
            "cloud_pct": 0, "soil_c": 1}
OUT_DIR = Path(os.getenv("HOURLY_WEATHER_DIR") or Path(__file__).resolve().parents[2] / "hourly_weather")
KEEP_CACHE_DAYS = 2
MAX_GAP = 6  # hours: the longest stretch between two steps we bridge; past it, the next model
# A region's whole run. The regions score back to back and the scores upload at 04:10, so a
# server that hangs must cost one night's hourly file, never the other regions' scores.
DEADLINE_MINUTES = 10
# Of those, what a model leaves each one after it: on 3 Dec 2026 a slow ICON-EU used all ten and ECMWF had none.
FALLBACK_MINUTES = 2


def _xyz(lats, lons):
    lat, lon = np.radians(lats), np.radians(lons)
    return np.column_stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)])


def nearest_cells(grid_lats, grid_lons, lats, lons):
    """Each point's nearest grid cell, or -1 where the model does not reach it: the nearest
    cell further than twice the grid's spacing (ICON-EU stops at 70.5° N, NBM at the US).
    Works on any grid ecCodes can list, regular or Lambert."""
    tree = cKDTree(_xyz(grid_lats, grid_lons))
    dist, cell = tree.query(_xyz(lats, lons))
    spacing = np.median(tree.query(_xyz(grid_lats[::997], grid_lons[::997]), k=2)[0][:, 1])
    return np.where(dist <= 2 * spacing, cell, -1)


COARSE_KM = 12  # grids coarser than this are blended between their four nearest cells


def blend_cells(grid_lats, grid_lons, lats, lons):
    """Each point's cells and their weights, -1 where the model does not reach it (as
    nearest_cells). On a fine grid (ICON-EU, NBM) its nearest cell; on a coarse one (ECMWF's
    0.25°, about 25 km) its four nearest, by inverse distance, so a field does not step in
    straight lines along the grid's rows and columns (a frost line along 47.625° N)."""
    tree = cKDTree(_xyz(grid_lats, grid_lons))
    spacing = np.median(tree.query(_xyz(grid_lats[::997], grid_lons[::997]), k=2)[0][:, 1])
    k = 4 if spacing * 6371 > COARSE_KM else 1
    dist, cell = tree.query(_xyz(lats, lons), k=k)
    dist, cell = dist.reshape(len(lats), k), cell.reshape(len(lats), k)
    cell = np.where(dist[:, :1] <= 2 * spacing, cell, -1)
    weights = 1 / np.maximum(dist, 1e-12)
    return cell, weights / weights.sum(axis=1, keepdims=True)


def blended(values, cells, weights):
    """A field at the points: its cells' values by weight; a cell with no value gives its
    weight to the others; NaN off the grid."""
    picked = np.where(cells >= 0, values[cells], np.nan)
    w = np.where(np.isnan(picked), 0.0, weights)
    total = w.sum(axis=1)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(total > 0, np.nansum(picked * w, axis=1) / total, np.nan).astype(np.float32)


def to_hours(kind, valid, values, hours, init):
    """One model variable, values[step, point] at its valid times, on our hours (each the
    end of its hour). 'state': instant values, linear between steps. 'accum': amount since
    the run started; 'mean': mean since the run started (ICON's radiation); 'hourly': amount
    in the hour ending at the step. Those three come out as the amount in, or the mean over,
    each hour. NaN where the model's steps do not reach, or lie more than MAX_GAP apart.
    'fixed': a field of the run's first step that holds for every hour (its ground)."""
    if kind == "fixed":
        return np.repeat(values[:1], len(hours), axis=0)
    t = np.asarray((valid - init) / HOUR, float)
    h = np.asarray((hours - init) / HOUR, float)
    out = np.full((len(h), values.shape[1]), np.nan)
    if kind == "state":
        if len(t) < 2:
            return out
        i = np.clip(np.searchsorted(t, h), 1, len(t) - 1)
        w = ((h - t[i - 1]) / (t[i] - t[i - 1]))[:, None]
        out = values[i - 1] * (1 - w) + values[i] * w
        out[(h < t[0]) | (h > t[-1]) | (t[i] - t[i - 1] > MAX_GAP)] = np.nan
        return out
    if kind == "hourly":
        start, rate = t - 1, values
    else:
        start = np.r_[0.0, t[:-1]]
        prev = np.vstack([np.zeros_like(values[:1]), values[:-1]])
        span = (t - start)[:, None]
        with np.errstate(divide="ignore", invalid="ignore"):
            if kind == "accum":
                rate = np.clip((values - prev) / span, 0, None)
            else:
                rate = (values * t[:, None] - prev * start[:, None]) / span
    i = np.searchsorted(t, h)  # the first step ending at or after the hour's end
    ok = i < len(t)
    i = np.minimum(i, len(t) - 1)
    ok &= (start[i] <= h - 1) & (t[i] - start[i] <= MAX_GAP)  # ... whose window holds the hour
    out[ok] = rate[i[ok]]
    return out


def source_vars(source, fields, hours, init):
    """{variable: values[hour, point]} from one run's sampled fields {field: {valid: values}};
    a variable missing one of its fields is left out."""
    out = {}
    for var, (kind, names, convert) in source.vars.items():
        if not all(fields.get(name) for name in names):
            continue
        valid = sorted(set.intersection(*(set(fields[name]) for name in names)))
        stacked = [np.stack([fields[name][v] for v in valid]) for name in names]
        # As the file keeps them: in to_hours' float64 two models' hours were 2.5 GB.
        out[var] = to_hours(kind, pd.DatetimeIndex(valid), convert(*stacked), hours, init).astype(np.float32)
    return out


def blend(layers):
    """Each value from the first layer (finest model first) that has it: (values, layer)."""
    out = np.full(layers[0].shape, np.nan, dtype=np.float32)
    src = np.full(layers[0].shape, -1, dtype=np.int8)
    for k, layer in enumerate(layers):
        take = np.isnan(out) & ~np.isnan(layer)
        out[take], src[take] = layer[take], k
    return out, src


def to_frame(hours, lats, lons, layers, names):
    """A row per hour and point; `source` names the run its temperature came from. Takes each variable out of
    `layers` as it goes, so the two are never whole in memory together."""
    n = len(lats)
    missing = np.full((len(hours), n), np.nan, dtype=np.float32)
    frame = pd.DataFrame({"time": hours.repeat(n), "lat": np.tile(lats, len(hours)),
                          "lon": np.tile(lons, len(hours))})
    for var in VARS:
        given = [layer.pop(var, missing) for layer in layers]
        if var == "ground_m":  # of the model each temperature is from (src, t2m_c's), not of the finest
            values = np.where(src >= 0, np.take_along_axis(np.stack(given), np.maximum(src, 0)[None], 0)[0], np.nan)
        else:
            values, src = blend(given)
        frame[var] = np.round(values.ravel(), DECIMALS[var]).astype(np.float32)
        if var == "t2m_c":  # categorical: as text it was 166 of the frame's 266 MiB
            frame["source"] = pd.Categorical.from_codes(src.ravel(), categories=names)
    return frame


def _write(frame, path):
    """Write by renaming a finished file into place: a run killed mid-write leaves the old
    file, not a broken one every later night would trip over."""
    part = Path(path).with_suffix(".tmp")
    frame.to_parquet(part, index=False, compression="zstd")
    part.replace(path)


def write_night(region_dir, frame, start):
    """Tonight's file, named by the first model's run start."""
    path = Path(region_dir) / "forecast" / f"{start:%Y%m%d%H}.parquet"
    path.parent.mkdir(parents=True, exist_ok=True)
    _write(frame, path)
    return path


def roll_past(region_dir, start):
    """Add to the daily past files the hours the newest earlier night covered up to tonight's
    run start and the past does not have yet: each hour once, from the newest run that
    started before it. A missed night is filled from the older run's longer leads. An hour
    belongs to the UTC day it starts in, as era5_rain's days. Daily, so a night rewrites two
    small files, not a month's. Returns the files written."""
    region_dir = Path(region_dir)
    earlier = sorted(p for p in (region_dir / "forecast").glob("*.parquet") if p.stem < f"{start:%Y%m%d%H}")
    if not earlier:
        return []
    rows = pd.read_parquet(earlier[-1], filters=[("time", "<=", start)])   # not its other six days
    past_dir = region_dir / "past"
    past_dir.mkdir(exist_ok=True)
    days = sorted(past_dir.glob("*.parquet"))
    if days:
        rows = rows[rows["time"] > pd.read_parquet(days[-1], columns=["time"])["time"].max()]
    written = []
    for day, part in rows.groupby((rows["time"] - HOUR).dt.floor("D")):
        path = past_dir / f"{day:%Y-%m-%d}.parquet"
        if path.exists():
            part = pd.concat([pd.read_parquet(path), part], ignore_index=True)
        _write(part, path)
        written.append(path)
    return written


def prune(folder, days):
    """Delete the files under `folder` older than `days`, then the folders left empty."""
    folder = Path(folder)
    if not folder.exists():
        return
    cutoff = time.time() - days * 86400
    for path in folder.rglob("*"):
        if path.is_file() and path.stat().st_mtime < cutoff:
            path.unlink()
    for path in sorted(folder.rglob("*"), reverse=True):
        if path.is_dir() and not any(path.iterdir()):
            path.rmdir()


def newest_run(source, session, now):
    """The newest complete run of the last day, or None. (ICON-EU's files last about a day.)"""
    for back in range(24):
        init = (now - back * HOUR).floor("h")
        if init.hour in source.cycles and source.ready(session, init):
            return init
    return None


def download(session, url, span, folder):
    """The file, or its byte span, in the cache folder; fetched unless already there."""
    path = Path(folder) / (hashlib.sha1(f"{url} {span}".encode()).hexdigest() + ".grib2")
    if not path.exists():
        headers = {"Range": f"bytes={span[0]}-{'' if span[1] is None else span[1]}"} if span else {}
        response = session.get(url, headers=headers, timeout=(10, 60))
        response.raise_for_status()
        data = bz2.decompress(response.content) if url.endswith(".bz2") else response.content
        part = path.with_suffix(".part")
        part.write_bytes(data)
        part.replace(path)
    return path


def decode(data, with_grid=False):
    """(valid time, values with NaN where the field has none, (lats, lons) or None) of one
    GRIB message. For an amount or a mean the valid time is the end of its window."""
    import eccodes  # here, not at the top: only the nightly weather needs it, after LightGBM loads
    gid = eccodes.codes_new_from_message(data)
    try:
        values = eccodes.codes_get_values(gid).astype(np.float32)
        # Missing by bitmap or, as NBM may, by packing. Counting them unpacks an NBM field a second time: only
        # where a value looks like one (22 s of a US region's night).
        missing = values == eccodes.codes_get(gid, "missingValue")
        if missing.any() and eccodes.codes_get(gid, "numberOfMissing"):
            values[missing] = np.nan
        # ICON's triangular cells have no rows (and list no coordinates: Source.grid).
        if eccodes.codes_is_defined(gid, "alternativeRowScanning") and eccodes.codes_get(gid, "alternativeRowScanning"):
            # NBM's rows alternate direction. ecCodes 2.50 lists every row's coordinates west
            # to east but returns values in file order: put every other row back, or half the
            # points read the mirror place across the US (the Finger Lakes' 17 Oct 2026 read
            # 20 °C; it is 8 °C, as WeatherAPI's 6 °C and GDAL's decoding agree).
            rows = values.reshape(-1, eccodes.codes_get(gid, "Ni"))
            rows[1::2] = rows[1::2, ::-1].copy()
        stamp = f"{eccodes.codes_get(gid, 'validityDate')}{eccodes.codes_get(gid, 'validityTime'):04d}"
        valid = pd.to_datetime(stamp, format="%Y%m%d%H%M", utc=True)
        grid = ((eccodes.codes_get_array(gid, "latitudes"), eccodes.codes_get_array(gid, "longitudes"))
                if with_grid else None)
    finally:
        eccodes.codes_release(gid)
    return valid, values, grid


def read_source(source, init, last, lats, lons, session, deadline):
    """{field: {valid time: values at the points}} of one run, NaN where the model does not
    reach. Downloads run in parallel and are decoded as they land. Up to 5% of the files may
    fail (fields no server would list count too); past `deadline` (epoch seconds) the run is
    given up (TimeoutError)."""
    files = source.files(session, init, last)
    folder = OUT_DIR / "cache" / source.name / f"{init:%Y%m%d%H}"
    folder.mkdir(parents=True, exist_ok=True)
    fields, cells = {}, None
    if source.grid:
        grid = [decode(download(session, url, None, folder).read_bytes())[1] for url in source.grid(init)]
        cells = blend_cells(*grid, lats, lons)
    failed = sum(url is None for _, url, _ in files)
    pool = ThreadPoolExecutor(source.workers)
    try:
        jobs = {pool.submit(download, session, url, span, folder): field for field, url, span in files if url}
        for job in as_completed(jobs, timeout=max(0.0, deadline - time.time())):
            path = None
            try:
                path = job.result()
                valid, values, grid = decode(path.read_bytes(), with_grid=cells is None)
            except Exception as e:  # noqa: BLE001  a file that won't download or decode counts as failed
                failed += 1
                print(f"Hourly weather: {source.name} file failed: {e!r}")
                if path is not None:
                    path.unlink(missing_ok=True)  # or the next region reads it from the cache
                continue
            if cells is None:
                cells = blend_cells(*grid, lats, lons)
            fields.setdefault(jobs[job], {})[valid] = blended(values, *cells)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    if failed > 0.05 * len(files):
        raise RuntimeError(f"{source.name}: {failed} of {len(files)} files failed")
    return fields


def upload(region_dir):
    """Copy the region's past days to R2 under hourly_weather/, as they lie under OUT_DIR, then
    keep here only the newest, which roll_past reads and adds to. A failed upload raises before
    anything is deleted, so those days go again the next night."""
    import r2
    s3 = r2.client()  # loads .env.secret, which holds the bucket name
    days = sorted((Path(region_dir) / "past").glob("*.parquet"))
    for path in days:
        s3.upload_file(str(path), os.environ["R2_BUCKET_NAME"],
                       f"hourly_weather/{path.relative_to(OUT_DIR).as_posix()}")
    for path in days[:-1]:
        path.unlink()


def summary(frame, seconds):
    """What tonight's file holds, for the run log."""
    print(f"Hourly weather: {len(frame):,} rows, {frame['time'].min()} to {frame['time'].max()}, {seconds:.0f} s")
    for var in VARS:
        print(f"  {var}: missing {frame[var].isna().mean():.1%}, {frame[var].min()} to {frame[var].max()}")
    print(f"  from: {frame['source'].value_counts(normalize=True).round(3).to_dict()}")


# Regions whose hours nothing reads yet: they start the night Huerta's frost table for them ships.
WAITING = {"RU": "frost_odds_RU.parquet"}


def _session():
    session = requests.Session()
    retry = Retry(total=3, backoff_factor=2, status_forcelist=(429, 500, 502, 503, 504),
                  allowed_methods=("GET", "HEAD"))
    session.mount("https://", HTTPAdapter(max_retries=retry, pool_maxsize=2 * WORKERS))
    return session


def run(region, points, now=None):
    """Tonight's hourly forecast at the region's points, the hours since last night added to
    the past, both copied to R2. Each model is found and read on its own: one model's
    outage costs that model, not the night. None for a region that is WAITING."""
    if region in WAITING and not r2.is_shipped(WAITING[region]):
        print(f"Hourly weather: none for {region} until {WAITING[region]} ships")
        return None
    started = time.time()
    deadline = started + DEADLINE_MINUTES * 60
    now = pd.Timestamp.now(tz="UTC") if now is None else now
    lats, lons = np.asarray(points, float).T
    session = _session()
    prune(OUT_DIR / "cache", KEEP_CACHE_DAYS)
    runs = []
    for source in SOURCES[CONTINENT[region]]:
        try:
            init = newest_run(source, session, now)
        except Exception as e:  # noqa: BLE001
            init = None
            print(f"Hourly weather: {source.name} run unknown: {e!r}")
        # Loud: ICON-EU was gone for 12 nights in Dec 2026 and ECMWF filled in without a word.
        print(f"{'[warn] ' if init is None else ''}Hourly weather: {source.name} run {init}")
        if init is not None:
            runs.append((source, init))
    if not runs:
        raise RuntimeError("no complete model run")
    start = runs[0][1]
    hours = pd.date_range(start + HOUR, periods=HOURS, freq="h")
    end = hours[-1] + 6 * HOUR  # a step past the last hour, to interpolate up to it
    layers, names = [], []
    for after, (source, init) in zip(reversed(range(len(runs))), runs):
        try:
            layers.append(source_vars(source, read_source(
                source, init, int((end - init) / HOUR), lats, lons, session,
                deadline - after * FALLBACK_MINUTES * 60), hours, init))
            names.append(f"{source.name} {init:%Y-%m-%d %H}z")
        except Exception as e:  # noqa: BLE001
            print(f"Hourly weather: {source.name} failed: {e!r}")
    if not layers:
        raise RuntimeError("no model run could be read")
    frame = to_frame(hours, lats, lons, layers, names)
    if frame["t2m_c"].isna().all():
        raise RuntimeError("no temperature at any point: nothing written")
    region_dir = OUT_DIR / region
    tonight = write_night(region_dir, frame, start)
    roll_past(region_dir, start)
    for path in (region_dir / "forecast").glob("*.parquet"):
        if path != tonight:  # only the newest is read again; older runs repeat its hours
            path.unlink()
    upload(region_dir)
    summary(frame, time.time() - started)
    return frame


if __name__ == "__main__":
    # python backend/hourly_weather.py NE: one region by hand, at its Earth coordinates.
    import sys

    from forecast_pipeline import _load_coords_any, get_required_env, load_dotenv
    root = Path(__file__).resolve().parents[1]
    load_dotenv(root / ".env")
    load_dotenv(root / ".env.secret")
    region = sys.argv[1]
    coords = _load_coords_any(get_required_env(f"{region}_UNIQUE_COORDINATES"))
    run(region, [(round(lat, 3), round(lon, 3)) for lat, lon in coords])
