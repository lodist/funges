#!/usr/bin/env python3
"""Build empirical seasonality curves from GBIF target-group ratios and upload to R2

A new quarter asks GBIF about 21,600 questions. On 1 January 2027 that held up every region's scoring by 5.5 hours, and
the questions GBIF refused left holes: the US curves went from 9 climate zones to 5. So the questions go out one at a
time, NIGHT_MINUTES of them before a night's scoring, the answers are kept in PROGRESS_DIR for the next night, and
the new curves go up together once every cell has answered. Until then the scoring uses the last ones.
"""
import argparse
import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from urllib.parse import urlparse

import boto3
import numpy as np
import pandas as pd

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from species_registry import gbif_taxon_param, get_empirical_taxon_map, infer_region

_THIS_YEAR = date.today().year

GBIF = "https://api.gbif.org/v1/occurrence/search"
FUNGI_KEY = 5  # Kingdom Fungi

# Fungi only — plants excluded (sighting date ≠ forageable date for perennials).
TAXON_MAP = get_empirical_taxon_map()

# GBIF boxes come from sampling_boxes(), not from here.
REGIONS = {
    "NE":  {"env": "NE_SEASON_CURVES"},
    "SE":  {"env": "SE_SEASON_CURVES"},
    "USE": {"env": "USE_SEASON_CURVES"},
    "USW": {"env": "USW_SEASON_CURVES"},
    "ANZ": {"env": "ANZ_SEASON_CURVES"},
    "RU": {"env": "RU_SEASON_CURVES"},
}

# Macro-regions for zone curves (EU = NE∪SE, US = USE∪USW, ANZ and RU on their own); both EU
# scripts share the EU file.
MACROS = {
    "EU": {"static_env": "EU_STATIC_INFO", "out_env": "EU_ZONE_SEASON_CURVES", "regions": ("NE", "SE")},
    "US": {"static_env": "US_STATIC_INFO", "out_env": "US_ZONE_SEASON_CURVES", "regions": ("USE", "USW")},
    "ANZ": {"static_env": "ANZ_STATIC_INFO", "out_env": "ANZ_ZONE_SEASON_CURVES", "regions": ("ANZ",)},
    "RU": {"static_env": "RU_STATIC_INFO", "out_env": "RU_ZONE_SEASON_CURVES", "regions": ("RU",)},
}
# Whose zone curves a new quarter rebuilds. Not Russia's: its 899 land cells would make 50,304 GBIF
# queries of the crawl's 21,536, and every region's scoring waits for it (on 1 Oct 2026 GBIF answered
# 7,840 in two hours). They are rebuilt by hand: --force --zones RU, or summed from the local
# season's grids as on 19 Dec 2026 (funges-lab species/2026-12-13-ru-all.md, "Zone curves").
QUARTERLY = ("EU", "US", "ANZ")

# What a month needs to open a species' season: this many finds and this share of the species' finds. One January find of
# giant puffball among 1,300 of all fungi read as 11% of October and opened January in Montana's frost; 19 reports
# from one Swedish winter did the same for a matsutake with 3,395 finds.
MONTH_FINDS, MONTH_SHARE = 5, 0.01

_ROOT = Path(__file__).resolve().parents[2]
NIGHT_MINUTES = 30      # of the zone crawl before a night's scoring: with it the scores are up before the upload job
PROGRESS_DIR = _ROOT.parent / "season_curves_progress"      # beside the checkout, which the nightly resets


def load_dotenv(dotenv_path):
    if not dotenv_path.exists():
        return
    for raw_line in dotenv_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def get_required_env(*names):
    for name in names:
        value = os.getenv(name)
        if value is not None and str(value).strip() != "":
            return value
    raise RuntimeError(f"Missing required environment variable. Checked: {', '.join(names)}")


def is_remote_path(path):
    return str(path).startswith(("http://", "https://"))


def r2_fetch(url):
    """Fetch a file from R2 via authenticated boto3."""
    key = urlparse(url).path.lstrip('/')
    client = boto3.client(
        's3',
        endpoint_url=get_required_env("R2_ENDPOINT_URL"),
        aws_access_key_id=get_required_env("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=get_required_env("R2_SECRET_ACCESS_KEY")
    )
    return client.get_object(Bucket=get_required_env("R2_BUCKET_NAME"), Key=key)["Body"].read()


def r2_last_modified(url):
    """R2 object's LastModified datetime, or None if it does not exist."""
    key = urlparse(url).path.lstrip('/')
    client = boto3.client(
        's3',
        endpoint_url=get_required_env("R2_ENDPOINT_URL"),
        aws_access_key_id=get_required_env("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=get_required_env("R2_SECRET_ACCESS_KEY")
    )
    try:
        return client.head_object(Bucket=get_required_env("R2_BUCKET_NAME"), Key=key)["LastModified"]
    except Exception:
        return None


def _quarter_index(d):
    """Absolute quarter number so consecutive quarters compare with '<' across year boundaries."""
    return d.year * 4 + (d.month - 1) // 3


def needs_rebuild():
    """Rebuild only when a zone-curve file is missing from R2 or was last built in an earlier
    quarter than today -> refreshes once per quarter, on the first run after the boundary."""
    today_q = _quarter_index(date.today())
    for macro in (MACROS[code] for code in QUARTERLY):
        lm = r2_last_modified(get_required_env(macro["out_env"]))
        if lm is None:
            print(f"[gate] {macro['out_env']} missing in R2 -> building")
            return True
        if _quarter_index(lm.date()) < today_q:
            print(f"[gate] {macro['out_env']} last built {lm.date()} (earlier quarter) -> building")
            return True
    print("[gate] zone curves present and built this quarter -> skipping (use --force to rebuild)")
    return False


def save_curves(data, dest):
    payload = json.dumps(data, indent=2).encode("utf-8")
    if is_remote_path(dest):
        key = urlparse(dest).path.lstrip("/")
        client = boto3.client(
            "s3",
            endpoint_url=get_required_env("R2_ENDPOINT_URL"),
            aws_access_key_id=get_required_env("R2_ACCESS_KEY_ID"),
            aws_secret_access_key=get_required_env("R2_SECRET_ACCESS_KEY"),
        )
        client.put_object(
            Bucket=get_required_env("R2_BUCKET_NAME"), Key=key,
            Body=BytesIO(payload).getvalue(), ContentType="application/json",
        )
        print(f"  uploaded to R2: {dest}")
    else:
        Path(dest).parent.mkdir(parents=True, exist_ok=True)
        Path(dest).write_bytes(payload)
        print(f"  wrote local: {dest}")


def _facet_month(taxon_keys, region, years, retries=10):
    params = [
        ("year", years), ("facet", "month"), ("facetLimit", "12"), ("limit", "0"),
        ("hasCoordinate", "true"),
        # Human observations only. Preserved specimens carry collection-date and
        # herbarium-campaign bias, and they are not the population the app serves.
        ("basisOfRecord", "HUMAN_OBSERVATION"),
        ("occurrenceStatus", "PRESENT"),
        ("decimalLatitude", f"{region['lat'][0]},{region['lat'][1]}"),
        ("decimalLongitude", f"{region['lon'][0]},{region['lon'][1]}"),
    ]
    for k in taxon_keys:
        params.append((gbif_taxon_param(k), str(k)))
    url = GBIF + "?" + urllib.parse.urlencode(params)
    for attempt in range(retries):
        try:
            d = json.load(urllib.request.urlopen(url, timeout=90))
            break
        except urllib.error.HTTPError as e:
            if attempt == retries - 1:
                raise
            if e.code == 429:
                retry_after = e.headers.get("Retry-After")
                wait = max(float(retry_after) if (retry_after and retry_after.isdigit()) else 0, 2.0 * (attempt + 1))
                time.sleep(wait)
            else:
                time.sleep(1.5 * (attempt + 1))
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))
    out = {m: 0 for m in range(1, 13)}
    if d.get("facets"):
        for c in d["facets"][0]["counts"]:
            out[int(c["name"])] = c["count"]
    return out, d["count"]


def build_curve(target_counts, fungi_counts, low, high, min_total):
    """Return {"multiplier": {...}, "ratio": {...}} for one species, or (None, total).

    `multiplier` is the smooth scoring factor, compressed into [low, high]. `ratio` is
    the same effort-normalised monthly signal *uncompressed* (peak = 1.0), which is what
    a season gate needs: compressing into [0.6, 1.0] threw away the only information
    that could distinguish a dead month from a peak one. A month below MONTH_FINDS or MONTH_SHARE
    counts as one without finds.
    """
    total = sum(target_counts.values())
    enough = max(MONTH_FINDS, MONTH_SHARE * total)
    ratio = {m: (target_counts[m] / fungi_counts[m] if fungi_counts[m] and target_counts[m] >= enough else 0.0)
             for m in range(1, 13)}
    mx = max(ratio.values())
    if total < min_total or mx <= 0:
        return None, total
    return {
        "multiplier": {m: round(low + (high - low) * (ratio[m] / mx), 3) for m in range(1, 13)},
        "ratio": {m: round(ratio[m] / mx, 4) for m in range(1, 13)},
    }, total


from collections import defaultdict


def generate_cells(lat_range, lon_range, cell_size):
    """Tile a bbox into (lat_lo, lat_hi, lon_lo, lon_hi) cells, clamping the last row/col."""
    cells = []
    lat = lat_range[0]
    while lat < lat_range[1]:
        lat_hi = min(lat + cell_size, lat_range[1])
        lon = lon_range[0]
        while lon < lon_range[1]:
            lon_hi = min(lon + cell_size, lon_range[1])
            cells.append((lat, lat_hi, lon, lon_hi))
            lon = lon_hi
        lat = lat_hi
    return cells


def majority_zone_in_cell(cell, lats, lons, zones):
    """Most common climate_zone among coords in the cell, or None if empty (ocean/unlabeled)."""
    lat_lo, lat_hi, lon_lo, lon_hi = cell
    mask = (lats >= lat_lo) & (lats < lat_hi) & (lons >= lon_lo) & (lons < lon_hi)
    if not mask.any():
        return None
    vals, counts = np.unique(zones[mask], return_counts=True)
    return str(vals[counts.argmax()])


def build_zone_curves(cell_results, low, high, min_total):
    """Sum per-cell (zone, species, fungi) counts into {zone: {species: curve}}; drop data-poor pairs."""
    zero = lambda: {m: 0 for m in range(1, 13)}
    zone_species = defaultdict(lambda: defaultdict(zero))
    zone_fungi = defaultdict(zero)
    for zone, sp_counts, fungi_counts in cell_results:
        for m in range(1, 13):
            zone_fungi[zone][m] += fungi_counts.get(m, 0)
        for sp, counts in sp_counts.items():
            for m in range(1, 13):
                zone_species[zone][sp][m] += counts.get(m, 0)

    out = {}
    for zone, sp_map in zone_species.items():
        curves = {}
        for sp, counts in sp_map.items():
            curve, _total = build_curve(counts, zone_fungi[zone], low, high, min_total)
            if curve:
                curves[sp] = curve
        if curves:
            out[zone] = curves
    return out


@lru_cache(maxsize=None)
def load_static_coords(env_name):
    """Load labeled (lat, lon, climate_zone) from a static-info CSV (local or remote)."""
    src = get_required_env(env_name)
    if is_remote_path(src):
        df = pd.read_csv(BytesIO(r2_fetch(src)))
    else:
        df = pd.read_csv(src)
    df = df[df["climate_zone"].notna()]  # else unlabeled coords tile as a spurious 'nan' zone
    return (
        df["Latitude"].astype(float).to_numpy(),
        df["Longitude"].astype(float).to_numpy(),
        df["climate_zone"].astype(str).to_numpy(),
    )


def _bounds(lats, lons):
    return {"lat": (float(lats.min()), float(lats.max())),
            "lon": (float(lons.min()), float(lons.max()))}


def sampling_boxes():
    """GBIF box per region and macro-region: the bounds of the coordinates it scores.

    A region curve scores every coordinate of its region that has no zone curve, so it
    has to be sampled there. The boxes used to be typed in and drifted from the regions:
    South Europe's stopped at 12° E and reached 55.5° N, so its curve came from Poland
    and Czechia and none of it from Spain, Portugal or north-west Italy, and the
    Mediterranean zones (no zone curves) scored on it. East US stopped at 37.5° N; West
    US reached 81.5° W, deep into the Midwest. A macro sets only its own regions' boxes: the
    few places along Russia's border that infer_region gives the region next door would
    otherwise shrink that region's box to themselves.
    """
    boxes = {}
    for code, macro in MACROS.items():
        lats, lons, _zones = load_static_coords(macro["static_env"])
        boxes[code] = _bounds(lats, lons)
        regions = np.array([infer_region(lon, lat) for lat, lon in zip(lats, lons)])
        for region in macro["regions"]:
            mask = regions == region
            if mask.any():
                boxes[region] = _bounds(lats[mask], lons[mask])
    return boxes


def fetch_cell_counts(cell, taxon_map, years):
    """GBIF month-facets for one cell: returns (fungi_counts, {species: counts})."""
    region = {"lat": (cell[0], cell[1]), "lon": (cell[2], cell[3])}
    fungi_counts, fungi = _facet_month([FUNGI_KEY], region, years)
    if not fungi:
        return fungi_counts, {}
    return fungi_counts, {sp: _facet_month(keys, region, years)[0] for sp, keys in taxon_map.items()}


def progress_file(macro_code, *asked):
    """Where a macro-region's answers wait. Another quarter, other species or other cells start a new file."""
    asked = hashlib.sha256(json.dumps(asked).encode()).hexdigest()[:12]
    return PROGRESS_DIR / f"{macro_code}_{_quarter_index(date.today())}_{asked}.jsonl"


def read_progress(path):
    """{cell: [fungi counts, {species: counts}]}. A cell cut off while writing is asked again."""
    done = {}
    for line in path.read_text(encoding="utf-8").splitlines() if path.exists() else ():
        try:
            cell, fungi, species = json.loads(line)
        except ValueError:
            continue
        months = lambda counts: {int(m): n for m, n in counts.items()}
        done[tuple(cell)] = [months(fungi), {sp: months(c) for sp, c in species.items()}]
    return done


def crawl_cells(macro_code, box, years, cell_size, deadline=None):
    """GBIF's answers for every land cell of a macro-region, one question at a time: [(zone, {species: counts}, fungi
    counts)]. Cells answered on an earlier night are read from disk. None when `deadline` (time.monotonic) passes first.
    """
    lats, lons, zones = load_static_coords(MACROS[macro_code]["static_env"])
    cells = generate_cells(box["lat"], box["lon"], cell_size)
    land = [(c, z) for c in cells for z in [majority_zone_in_cell(c, lats, lons, zones)] if z]
    path = progress_file(macro_code, years, TAXON_MAP, cells)
    done = read_progress(path)
    print(f"  {len(land)} land cells of {len(cells)} total, {sum(c in done for c, _ in land)} answered before")
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", encoding="utf-8") as f:
        f.write("\n")       # closes a half line
        for cell, _ in land:
            if cell in done:
                continue
            if deadline is not None and time.monotonic() > deadline:
                print(f"  {len(done)}/{len(land)} cells answered; the rest on the next night")
                return None
            done[cell] = fetch_cell_counts(cell, TAXON_MAP, years)
            f.write(json.dumps([cell, *done[cell]]) + "\n")
            f.flush()
            if len(done) % 25 == 0:
                print(f"  {len(done)}/{len(land)} cells fetched...")
    return [(zone, done[cell][1], done[cell][0]) for cell, zone in land]


def build(args, deadline=None):
    """{where it goes: curves} for every file, or None when `deadline` passes before every cell has answered."""
    dest = lambda name, env: (str(Path(args.out_dir) / f"{name}_season_curves.json") if args.local_only
                              else get_required_env(env))
    boxes, files = sampling_boxes(), {}

    # 1) Zone curves (primary signal): per climate zone, one file per macro-region.
    if args.regions_only:
        print("[skip] --regions-only: zone curves not rebuilt")
    for macro_code in () if args.regions_only else args.zones:
        print(f"[{macro_code}] zone curves...")
        cells = crawl_cells(macro_code, boxes[macro_code], args.years, args.cell_size, deadline)
        if cells is None:
            return None
        curves = build_zone_curves(cells, args.low, args.high, args.min_total)
        print(f"[{macro_code}] {sum(map(len, curves.values()))} curve(s) across {len(curves)} zone(s)")
        files[dest(f"{macro_code}_zone", MACROS[macro_code]["out_env"])] = curves

    # 2) Region curves (fallback layer): one curve set per region.
    for region, reg in REGIONS.items():
        box = boxes[region]
        print(f"[{region}] GBIF box lat {box['lat']} lon {box['lon']}")
        fungi, fungi_total = _facet_month([FUNGI_KEY], box, args.years)
        curves = {}
        for sp, keys in TAXON_MAP.items():
            time.sleep(0.2)
            tgt, _ = _facet_month(keys, box, args.years)
            curve, total = build_curve(tgt, fungi, args.low, args.high, args.min_total)
            status = "ok" if curve else f"SKIP (only {total} sightings < {args.min_total})"
            print(f"[{region}] {sp:12s} target={total:6d} fungi={fungi_total:8d}  {status}")
            if curve:
                curves[sp] = curve
        print(f"[{region}] {len(curves)} curve(s)")
        files[dest(region, reg["env"])] = curves
    return files


def main():
    """True when the curves were current and nothing was asked."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--years", default=f"{_THIS_YEAR - 6},{_THIS_YEAR}",
                    help="GBIF year range")
    # Stays at 0.6 deliberately. Dropping it to 0.2 was measured on the Apr-Aug 2026 grid
    # (scripts/qa_season_simulate.py): season AUC 0.931 -> 0.950 and dead-month
    # false positives 4.6% -> 0%, but in-season cell-days above the recommendation
    # threshold fell 56% -> 40%, median onset error rose 15 -> 41 days, and four
    # region-species never reached the threshold at all. The gate in backend/seasonality.py
    # buys the same separation without suppressing the real season, so it does the cutting
    # and this floor only keeps the shoulder season smooth.
    ap.add_argument("--low", type=float, default=0.6, help="multiplier floor (dead-season)")
    ap.add_argument("--high", type=float, default=1.0, help="multiplier ceiling (peak)")
    ap.add_argument("--min-total", type=int, default=200,
                    help="min target sightings to trust a curve")
    ap.add_argument("--cell-size", type=float, default=2.0, help="zone-curve grid cell size (degrees)")
    ap.add_argument("--local-only", action="store_true",
                    help="skip R2 upload and write curves to --out-dir instead")
    ap.add_argument("--out-dir", default=".", help="local output dir (for --local-only)")
    ap.add_argument("--force", action="store_true", help="rebuild even if curves are current this quarter")
    ap.add_argument("--zones", nargs="+", choices=list(MACROS), default=list(QUARTERLY),
                    help="macro-regions whose zone curves are crawled (default: the quarterly ones)")
    ap.add_argument("--regions-only", action="store_true",
                    help="skip the zone-curve crawl (hundreds of GBIF cell fetches); useful "
                         "for checking a region curve change without a full rebuild")
    args = ap.parse_args()

    load_dotenv(_ROOT / ".env")
    load_dotenv(_ROOT / ".env.secret")

    # Self-gate: skip the (expensive) build unless curves are missing or a new quarter has
    # started. --local-only and --force always build. Safe to schedule this daily — it no-ops
    # except on the first nights of a quarter.
    night = not args.local_only and not args.force
    if night and not needs_rebuild():
        return True
    try:
        files = build(args, time.monotonic() + 60 * NIGHT_MINUTES if night else None)
    except Exception as e:
        if not night:
            raise
        print(f"[warn] season curves: {e}; the scoring keeps the last ones, the next night goes on from here")
        return False
    if files is None:
        return False
    for dest, curves in reversed(files.items()):     # the zones' last: needs_rebuild() goes by them
        save_curves(curves, dest)
    if not args.local_only and not args.regions_only:
        for macro_code in args.zones:
            for path in PROGRESS_DIR.glob(f"{macro_code}_*.jsonl"):
                path.unlink()
    return False


if __name__ == "__main__":
    from process_priority import normal_priority
    normal_priority()   # not the scheduled task's low CPU, memory and I/O priority
    current = main()
    # ponytail: the scheduler exe only runs this script before scoring, so the range
    # priors (same GBIF source, same quarterly refresh) ride along. Give them their own
    # scheduler step the next time Scoring.exe is rebuilt. Any flag means a manual
    # season-curve run, which must not publish priors. They take most of an hour, so they
    # wait for a night without a crawl.
    if current and len(sys.argv) == 1:
        import build_range_priors
        build_range_priors.run_safely()
