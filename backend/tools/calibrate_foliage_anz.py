#!/usr/bin/env python3
"""Does the fall-foliage clock work in Australia and New Zealand (the ANZ region)?

The US and European layers (backend/foliage.py; calibrate_foliage.py, calibrate_foliage_eu.py)
count cold degree-days below 33 °C from 15 August and peak at a requirement: 1,031 °C·days in
the US, 1,539 in Europe. In the south the same clock would start on 15 February. This asks
whether it beats one fixed date there, with its own requirement or the northern ones as they
are, for the planted colour trees (maples, deciduous oaks, liquidambar, ginkgo, birches,
poplars, ...: AU/NZ autumn colour is almost all planted) and, apart, for Tasmania's one native
deciduous tree, Nothofagus gunnii.

Temperatures: NASA POWER daily T2M, as the other spectacles, moved from POWER's grid elevation
to the median ground elevation of the records (Copernicus 90 m via Open-Meteo) at bloom.LAPSE.
A season runs from 1 January (index 0) to 31 July (index 211).

Records: iNaturalist, February - July 2016-2026, any grade and cultivated ones too (most AU/NZ
maples are street and garden trees, which iNaturalist marks cultivated, so research grade keeps
almost none). Coloured: the "Leaves" annotation (39 Colored Leaves) where there is one, else the
first photo as CLIP reads it (data_tools' foliage_colour_photos.py writes colour_labels.parquet
to the cache: id, p_flower read as p_colour), from PHOTO_COLOUR up. The annotation alone holds about 235 coloured
records of the planted trees in AU + NZ and 168 of N. gunnii: too few cell-years to test on.
The observed peak is the US one: per POWER cell (0.5 x 0.625 degrees) and year, the median date
of the coloured records, MIN_COLOURED at least.

Tests (mean absolute error in days; NO_PEAK charged where a model gives none by 31 July):
1. Leave one year out: one fixed date (the training median), a latitude + elevation line,
   the clock with its own requirement (the training cell-years' median sum on the observed
   day), and the clock at the US and EU requirements as they are.
2. Australia <-> New Zealand: fitted on one, scored on the other.
3. A paired bootstrap over the held-out years of the clock's gain on the fixed date.
4. A normal year (2016-2025 means of each year's predicted day) at well-known places.

    python backend/tools/calibrate_foliage_anz.py [--cache DIR] [--min-colored N] [--annotated-only] [--photo-cut P]
    python backend/tools/calibrate_foliage_anz.py --fetch-only   # records only (for the photo labels)

Requests, all cached and sequential: iNaturalist v2 pages (1 s apart), POWER series per cell
(calibrate_wattle's span, so its cache can be copied in), Open-Meteo elevations.
"""
import argparse
import sys
import urllib.parse
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

_TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(_TOOLS.parent))
sys.path.insert(0, str(_TOOLS))
import bloom  # noqa: E402
import calibrate_bluebell as cb  # noqa: E402  (fetching)
import calibrate_foliage as cf  # noqa: E402  (the clock, the leaf annotation)
import calibrate_heather as ch  # noqa: E402  (POWER)
import calibrate_wattle as cw  # noqa: E402  (ground elevations; POWER_SPAN set on ch)

ROOT = _TOOLS.parents[1]
CACHE = ROOT.parent / "spectacles_calibration" / "foliage_anz" / "cache"
cb.UA = {"User-Agent": "funges-calibrate-foliage/1.0 (+https://www.fung.es)"}
FIELDS = cf.FIELDS + ",quality_grade,captive"
PLACES = {"AU": 6744, "NZ": 6803}  # iNaturalist places
FAGUS = 179025  # Nothofagus gunnii
PLANTED = {**cf.GENERA, "Ginkgo": 151882, "Pistacia chinensis": 143792, "Larix": 55571}
# Evergreen (or nearly) oaks and ashes common in AU/NZ gardens: their "green" records say nothing.
EVERGREEN = cf.EVERGREEN | {"Quercus coccifera", "Quercus rotundifolia", "Quercus canariensis", "Quercus alnifolia",
                            "Quercus calliprinos", "Fraxinus uhdei", "Fraxinus griffithii"}
D1, D2, MONTHS = "2016-01-01", "2026-07-31", "2,3,4,5,6,7"
YEARS = range(2016, 2027)
N_DAYS = 212  # 1 January - 31 July
START, BASE = 45, 33.0  # 15 February: the northern clock's 15 August
US_REQ, EU_REQ = 1031.0, 1539.0
MIN_COLORED = 6
PHOTO_LABELS = "colour_labels.parquet"
PHOTO_COLOUR = 0.5
NO_PEAK = 30.0
SOUTH_LIMIT = -28.0  # Australia: the app's temperate area, as for wattle
# Well-known autumn places (lat, lon) for the normal-year table.
SITES = {"Bright": (-36.73, 146.96), "Mount Macedon": (-37.40, 144.58), "Mount Wilson": (-33.50, 150.38),
         "Orange": (-33.28, 149.10), "Canberra": (-35.28, 149.13), "Hahndorf": (-35.03, 138.81),
         "Hobart": (-42.88, 147.33), "Arrowtown": (-44.94, 168.83), "Christchurch": (-43.53, 172.63),
         "Hawke's Bay (Havelock N.)": (-39.67, 176.88), "Mt Field (fagus)": (-42.68, 146.60),
         "Cradle Mtn (fagus)": (-41.65, 145.95)}


def day_name(idx):
    d = date(2027, 1, 1) + timedelta(days=int(round(idx)))
    return f"{d.day} {d:%b}"


# --- Records ---------------------------------------------------------------------

def pages(cache, country, taxa, tag, when=None):
    """The records of `taxa` in `country`, February - July 2016-2026 unless `when` ({} for all)."""
    when = {"month": MONTHS, "d1": D1, "d2": D2} if when is None else when
    q0 = {"taxon_id": ",".join(map(str, taxa)), "place_id": PLACES[country], **when,
          "per_page": 200, "order_by": "id", "order": "asc", "fields": FIELDS}
    page, above = 1, 0
    while True:
        js = cb.fetch_json(cw.INAT + urllib.parse.urlencode({**q0, "id_above": above}),
                           cache / "inat" / f"{country}_{tag}_{page}.json.gz",
                           lambda j: "results" in j and len(j["results"]) == min(200, j["total_results"]), pause=1.0)
        yield from js["results"]
        if len(js["results"]) < 200:
            break
        above, page = js["results"][-1]["id"], page + 1


def records(cache):
    """Every record as one table: group (planted | fagus), leaf state, p_colour, coloured."""
    rows = []
    for country in PLACES:
        for group, taxa in (("planted", PLANTED.values()), ("fagus", [FAGUS])):
            if group == "fagus" and country == "NZ":
                continue
            for o in pages(cache, country, taxa, group):
                name = (o.get("taxon") or {}).get("name", "")
                if not o.get("location") or o.get("obscured") or not o.get("observed_on") or name in EVERGREEN:
                    continue
                if group == "planted" and name.startswith("Nothofagus"):
                    continue
                if (o.get("positional_accuracy") or 0) > 1000:
                    continue
                lat, lon = map(float, o["location"].split(","))
                rows.append((o["id"], o["observed_on"], lat, lon, name, group, country, cf.leaf_state(o),
                             o.get("quality_grade"), bool(o.get("captive"))))
    df = pd.DataFrame(rows, columns=["id", "date", "lat", "lon", "taxon", "group", "country", "leaf", "grade",
                                     "captive"]).drop_duplicates("id")
    df["date"] = pd.to_datetime(df.date, errors="coerce")
    df = df.dropna(subset=["date"])
    df = df[df.date.dt.year.isin(YEARS) & ((df.country == "NZ") | (df.lat < SOUTH_LIMIT))]
    df["year"] = df.date.dt.year
    df["idx"] = (df.date - pd.to_datetime(df.year.astype(str) + "-01-01")).dt.days
    labels = cache / PHOTO_LABELS
    lab = pd.read_parquet(labels).drop_duplicates("id").set_index("id") if labels.exists() else None
    p = {} if lab is None else lab.p_colour if "p_colour" in lab else lab.p_flower  # the labeller's name
    df["p_colour"] = df.id.map(p)
    return df.reset_index(drop=True)


def coloured(df, annotated_only=False, cut=PHOTO_COLOUR):
    """Coloured as annotated, else (no Leaves annotation) as the photo shows."""
    if annotated_only:
        return df.leaf == "colored"
    return (df.leaf == "colored") | ((df.leaf == "") & (df.p_colour >= cut))


# --- Cell-years ------------------------------------------------------------------

def season(series, year):
    first = pd.Timestamp(year, 1, 1)
    a = series[first:first + pd.Timedelta(days=N_DAYS - 1)].to_numpy()
    return a if len(a) == N_DAYS and np.isfinite(a).all() else None


def cells(df, cache, min_colored=MIN_COLORED):
    """One row per POWER cell and year with >= min_colored coloured records, and its daily means."""
    clat, clon = ch.power_cell(df.lat, df.lon)
    df = df.assign(clat=clat, clon=clon)
    df = df.groupby(["clat", "clon", "year"]).filter(lambda h: len(h) >= min_colored)
    if not len(df):
        return pd.DataFrame(), np.zeros((0, N_DAYS))
    df = df.assign(ground=cw.ground_elevation(df.lat.to_numpy(), df.lon.to_numpy(), cache))
    out, temps = [], []
    for (clat, clon), g in df.groupby(["clat", "clon"]):
        series, elev = ch.power(clat, clon, cache)
        for year, h in g.groupby("year"):
            a = season(series, year)
            if a is None:
                continue
            ground = float(np.nanmedian(h.ground)) if np.isfinite(h.ground).any() else elev
            out.append(dict(lat=clat, lon=clon, elev=elev, ground=ground, year=year, n=len(h),
                            country=h.country.mode().iloc[0], obs=float(np.median(h.idx))))
            temps.append(a + bloom.LAPSE * (elev - ground))
    return pd.DataFrame(out), np.array(temps)


# --- Models ----------------------------------------------------------------------

def clock(t):
    return cf.cold_sum(t, ("cdd", START, BASE))


def err(pred, obs):
    e = np.abs(pred - obs)
    return np.where(np.isfinite(e), e, NO_PEAK)


def fit_predict(kind, c, curve, train, test):
    """Predicted index for the test rows, fitted on the train rows."""
    if kind == "fixed":
        return np.full(test.sum(), np.median(c.obs[train]))
    if kind == "line":
        X = np.column_stack([np.ones(len(c)), c.lat, c.ground])
        beta, *_ = np.linalg.lstsq(X[train], c.obs[train], rcond=None)
        return X[test] @ beta
    if kind == "own":
        req = np.nanmedian(cf.at(curve[train], c.obs[train].to_numpy()))
        return cf.predict(curve[test], req)
    req = {"US": US_REQ, "EU": EU_REQ}[kind]
    return cf.predict(curve[test], req)


KINDS = ("fixed", "line", "own", "US", "EU")
LABEL = {"fixed": "one fixed date", "line": "latitude + elevation line", "own": "clock, own requirement",
         "US": f"clock at the US {US_REQ:.0f}", "EU": f"clock at the EU {EU_REQ:.0f}"}


def loyo(c, curve):
    """{kind: per-cell-year error} leaving each year out."""
    out = {k: np.full(len(c), np.nan) for k in KINDS}
    for y in sorted(c.year.unique()):
        test = (c.year == y).to_numpy()
        if test.all():
            continue
        for k in KINDS:
            out[k][test] = err(fit_predict(k, c, curve, ~test, test), c.obs[test].to_numpy())
    return out


def bootstrap(c, e_model, e_fixed, reps=4000, seed=0):
    """Share of year-resamples where the model's LOYO error is below the fixed date's."""
    years = c.year.to_numpy()
    uy = np.unique(years)
    gain = {y: (e_fixed[years == y].sum() - e_model[years == y].sum(), (years == y).sum()) for y in uy}
    rng = np.random.default_rng(seed)
    wins = 0
    for _ in range(reps):
        pick = rng.choice(uy, len(uy))
        g, n = map(sum, zip(*(gain[y] for y in pick)))
        wins += g / n > 0
    return wins / reps


def report(name, c, t):
    print(f"\n=== {name}: {len(c)} cell-years in {c.groupby(['lat', 'lon']).ngroups} cells, "
          f"{c.year.nunique()} years, {int(c.n.sum())} coloured records ===")
    if len(c) < 8 or c.year.nunique() < 3:
        print("Too few to test.")
        return
    curve = clock(t)
    own = np.nanmedian(cf.at(curve, c.obs.to_numpy()))
    print(f"Observed peak: median {day_name(c.obs.median())}, IQR {day_name(c.obs.quantile(.25))} - "
          f"{day_name(c.obs.quantile(.75))}. Own requirement on all: {own:.0f} °C·days "
          f"(US {US_REQ:.0f}, EU {EU_REQ:.0f}).")
    e = loyo(c, curve)
    print("\n1. Leave one year out (MAE, days)")
    for k in KINDS:
        none = int(np.isnan(fit_predict(k, c, curve, np.ones(len(c), bool), np.ones(len(c), bool))).sum()) \
            if k in ("own", "US", "EU") else 0
        print(f"  {LABEL[k]:<30} {np.nanmean(e[k]):6.2f}" + (f"   ({none} without a peak by 31 Jul)" if none else ""))
    print(f"  bootstrap: clock (own) beats the fixed date in {bootstrap(c, e['own'], e['fixed']):.0%} "
          "of year resamples")
    # Year to year: within each cell seen in 2+ years, this year's departure from the cell's mean, observed
    # against predicted (leave one year out); place to place: the cells' mean observed and predicted days.
    pred = np.full(len(c), np.nan)
    for y in sorted(c.year.unique()):
        test = (c.year == y).to_numpy()
        if not test.all():
            pred[test] = fit_predict("own", c, curve, ~test, test)
    d = c.assign(pred=pred).dropna(subset=["pred"])
    key = d.groupby(["lat", "lon"])
    multi = key.obs.transform("size") >= 2
    a_obs, a_pred = (d.obs - key.obs.transform("mean"))[multi], (d.pred - key.pred.transform("mean"))[multi]
    m = key[["obs", "pred"]].mean()
    print(f"  year to year (within {int(multi.sum())} cell-years of cells seen 2+ years): r = "
          f"{np.corrcoef(a_obs, a_pred)[0, 1]:.2f}, observed SD {a_obs.std():.1f} d, predicted SD {a_pred.std():.1f} d; "
          f"place to place ({len(m)} cells): r = {np.corrcoef(m.obs, m.pred)[0, 1]:.2f}")
    by_year = pd.DataFrame({"year": c.year, "obs": c.obs, "fixed": e["fixed"], "own": e["own"]})
    print("  per held-out year (cell-years, fixed, own):",
          ", ".join(f"{y}: {len(g)}, {g.fixed.mean():.1f}, {g.own.mean():.1f}" for y, g in by_year.groupby("year")))
    if c.country.nunique() == 2:
        print("\n2. Australia <-> New Zealand (MAE, days)")
        for a, b in (("AU", "NZ"), ("NZ", "AU")):
            train, test = (c.country == a).to_numpy(), (c.country == b).to_numpy()
            if train.sum() < 5 or test.sum() < 5:
                print(f"  {a} -> {b}: too few")
                continue
            cells_ = "  ".join(f"{k} {err(fit_predict(k, c, curve, train, test), c.obs[test].to_numpy()).mean():.2f}"
                               for k in KINDS)
            print(f"  {a} -> {b} ({test.sum()} cell-years): {cells_}")
    return own


def normal_year(cache, own_planted, own_fagus):
    """Each site's predicted day per year 2016-2025 on POWER at the cell's own elevation, and its median."""
    print("\n4. A normal year at well-known places (median of 2016-2025 predicted days, POWER at the cell's "
          "elevation)")
    for site, (lat, lon) in SITES.items():
        clat, clon = ch.power_cell(lat, lon)
        series, elev = ch.power(float(clat), float(clon), cache)
        ground = float(cw.ground_elevation(np.array([lat]), np.array([lon]), cache)[0])
        t = np.array([a for y in range(2016, 2026) if (a := season(series, y)) is not None])
        curve = clock(t + bloom.LAPSE * (elev - ground))
        req = own_fagus if "fagus" in site else own_planted
        cols = [f"{k} {day_name(np.nanmedian(cf.predict(curve, r)))}" for k, r in
                (("own", req), ("US", US_REQ), ("EU", EU_REQ)) if r is not None and np.isfinite(r)]
        print(f"  {site:<26} {ground:5.0f} m   " + "   ".join(cols))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, default=CACHE)
    ap.add_argument("--min-colored", type=int, default=MIN_COLORED)
    ap.add_argument("--annotated-only", action="store_true")
    ap.add_argument("--fetch-only", action="store_true")
    ap.add_argument("--photo-cut", type=float, default=PHOTO_COLOUR, help="p_colour from which a photo counts")
    args = ap.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    rec = records(args.cache)
    print(f"{len(rec)} records: " + ", ".join(f"{g}/{k} {n}" for (g, k), n in rec.groupby(["group", "country"]).size()
                                             .items()))
    print(f"Leaves annotation: {rec.leaf.value_counts().to_dict()}; photo labels: {rec.p_colour.notna().sum()}")
    if args.fetch_only:
        return
    ch.POWER_SPAN = cw.POWER_SPAN
    own = {}
    for group in ("planted", "fagus"):
        r = rec[(rec.group == group) & coloured(rec, args.annotated_only, args.photo_cut)]
        c, t = cells(r, args.cache, args.min_colored)
        if len(c):
            c.to_csv(args.cache / f"cells_{group}{'_annotated' if args.annotated_only else ''}.csv", index=False)
        own[group] = report(f"{group} ({'annotated' if args.annotated_only else 'annotated + photo'})", c, t)
    normal_year(args.cache, own.get("planted"), own.get("fagus"))


if __name__ == "__main__":
    main()
