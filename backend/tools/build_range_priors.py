#!/usr/bin/env python3
"""Build per-species range priors from GBIF occurrence density and upload to R2.

A range prior answers "can this species grow here?": how likely the few (or zero)
records near a cell are if the species did grow there. Many records, or too few
observations of its kingdom to tell, mean yes; a well-observed area with almost
none of it means no. It replaces the hand-drawn climate-zone allow-lists, which
cut the map along straight lines and knew nothing about where a species grows.

Surveys and atlases skip what they find too common to record, so on all sources a
thoroughly surveyed region can look empty of its commonest weeds. Casual platforms,
where people log whatever they come across, can therefore prove a species present
and lift the prior back up; they never add absence.
"""
import argparse
import io
import json
import math
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d, uniform_filter1d
from scipy.special import gammaincc

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from species_registry import gbif_taxon_param, get_range_taxon_map, get_region_species

_THIS_YEAR = date.today().year
_ROOT = Path(__file__).resolve().parents[2]

# The adhoc endpoint queries the live occurrence index. The precomputed density
# tiles lag it: 1230 vs 1668 B. edulis records on one Scottish tile.
GBIF_TILE = "https://api.gbif.org/v2/map/occurrence/adhoc/{z}/{x}/{y}.mvt"
GBIF_SPECIES = "https://api.gbif.org/v1/species/{key}"
ZOOM = 4  # EPSG:4326 tiles of 11.25°; adhoc clusters records to ~0.2° at any zoom
STEP = 0.1  # grid cell, degrees
KM_PER_DEG = 111.32

# Covers every RegionConfig lat/lon range in the macro (EU = NE ∪ SE, US = USE ∪ USW, ANZ its places).
MACROS = {
    "EU": {"lat": (34.0, 71.5), "lon": (-25.0, 42.5), "env": "EU_RANGE_PRIORS", "regions": ("NE", "SE")},
    "US": {"lat": (24.0, 49.5), "lon": (-125.5, -67.0), "env": "US_RANGE_PRIORS", "regions": ("USE", "USW")},
    "ANZ": {"lat": (-48.0, -10.0), "lon": (114.0, 179.0), "env": "ANZ_RANGE_PRIORS", "regions": ("ANZ",),
            "split_lon": 160.0},  # the Tasman Sea: Australia west of it, New Zealand east
    # Russia, Kaliningrad to the antimeridian; the box takes in the neighbours' finds along its borders too.
    # Its east is recorded so thinly that 150 km rarely holds enough looking to rule anything out
    # (hazel, elder and sloes read as possible at Khabarovsk and Yakutsk), so a third test over
    # 700 km says no where a species is missing from all of that ground. On 2026's held-out
    # sightings in Russia it excludes none that the two scales kept.
    "RU": {"lat": (41.0, 82.0), "lon": (19.0, 180.0), "env": "RU_RANGE_PRIORS", "regions": ("RU",),
           "scales_km": (50.0, 150.0, 700.0)},
}

SIGMA_KM = 50.0  # smoothing radius: wide enough that one empty cell is not evidence
# Local and regional scale. Around central Kansas 50 km holds 325 fungi records, too
# few to rule B. edulis out; at 150 km the Missouri/Kansas ground has tens of
# thousands and none of it. A species must be consistent with both.
SCALES_KM = (SIGMA_KM, 150.0)
# A population this much rarer than the species' typical share still counts as
# growing there. F. vesca in the Great Smokies (35 iNaturalist observations against
# 290 of F. virginiana) sits near 4% of its typical share, amaranth in Scotland near
# 0.5%: 0.05 zeroed the Smokies, 0.02 keeps them (0.92) and Scotland at 0.
TOLERANCE = 0.02
# Casual platforms, where people log whatever wild thing they come across, with photos.
# Finland's Kastikka floristic archive holds 4.2M of its 6.4M plant records and 1.2
# dandelions per 10,000 (Sweden 28.6), so on all sources Finland read as dandelion-free.
# Pl@ntNet is left out: it identifies garden plants as readily as wild ones, and its
# records (528 of France's 924 casual raspberries) lifted lowland France where the
# botanical conservatories, which map wild flora, rightly have none.
CASUAL_DATASETS = (
    "50c9509d-22c7-4a22-a47d-8c48425ef4a7",  # iNaturalist research grade: cultivated excluded
    "8a863029-f435-446a-821e-275f4f641165",  # Observation.org
    "d714382d-5890-4234-ae81-696eeb53658a",  # Mushroom Observer
)
# Casual records rescue a species only as proof: when they would be unlikely had it
# grown here at under this share of its typical casual share. Against held-out 2026
# sightings, 0.2 left central Finland's dandelions at 0.63; 0.05 and 0.1 both lift
# Finland to 1.00 and keep Scottish amaranth and Stockholm chestnut at 0. The held-out
# score cannot penalise a false rescue (a planted tree photographed in 2026 is a
# "real sighting"), so of the two the stricter one is used.
RESCUE_SHARE = 0.1
# Where a macro region is split (`split_lon`), a side with at least this many records of a
# species also judges its own find areas by its own typical share: Christchurch logs so much
# B. edulis that it set the bar for both countries, and the records near Melbourne read as
# "does not grow here". Only near records: a country's low share says nothing about its cities
# where nobody has found it.
OWN_SHARE_RECORDS = 20
# The local evidence scoring reads (range_prior.local_records_values): a record of the
# species within this many km (a box; the adhoc tiles place records to ~0.2°, so less
# would be noise), else whether its kingdom's records there would have held LOOKED_RECORDS
# of it at its typical share (no record after that much looking: it likely does not grow
# there; e^-3 = 5%). Each species' factor for the two is fitted by tools/fit_local_records.py.
RECORDED_KM = 10.0
LOOKED_RECORDS = 3.0
# Stamped into the published files, so a change of method rebuilds them on the next run.
METHOD = "possibility-2scale+casual-rescue-v1+local-10km+own-country-share+present-only"


# --- GBIF vector tiles -----------------------------------------------------

def _varint(buf, i):
    shift = result = 0
    while True:
        b = buf[i]
        i += 1
        result |= (b & 0x7F) << shift
        if b < 0x80:
            return result, i
        shift += 7


def _fields(buf):
    """Yield (field number, value) for a protobuf message."""
    i = 0
    while i < len(buf):
        key, i = _varint(buf, i)
        wire = key & 7
        if wire == 0:
            value, i = _varint(buf, i)
        elif wire == 2:
            length, i = _varint(buf, i)
            value, i = buf[i:i + length], i + length
        elif wire == 5:
            value, i = buf[i:i + 4], i + 4
        elif wire == 1:
            value, i = buf[i:i + 8], i + 8
        else:
            raise ValueError(f"unsupported protobuf wire type {wire}")
        yield key >> 3, value


def _packed(buf):
    out, i = [], 0
    while i < len(buf):
        value, i = _varint(buf, i)
        out.append(value)
    return out


def _zigzag(n):
    return (n >> 1) ^ -(n & 1)


def _tile_value(buf):
    for num, value in _fields(buf):
        if num == 1:
            return value.decode()
        if num == 2:
            return struct.unpack("<f", value)[0]
        if num == 3:
            return struct.unpack("<d", value)[0]
        if num in (4, 5):
            return value
        if num == 6:
            return _zigzag(value)
        if num == 7:
            return bool(value)
    return None


def decode_points(tile):
    """Yield (x, y, total, extent) for each point of a GBIF occurrence tile.

    ponytail: a points-only Mapbox Vector Tile reader; GBIF point tiles carry
    nothing else, so a full MVT dependency buys nothing here.
    """
    for num, layer in _fields(tile):
        if num != 3:
            continue
        keys, values, features, extent = [], [], [], 4096
        for n, value in _fields(layer):
            if n == 2:
                features.append(value)
            elif n == 3:
                keys.append(value.decode())
            elif n == 4:
                values.append(_tile_value(value))
            elif n == 5:
                extent = value
        for feature in features:
            tags, geometry = [], []
            for n, value in _fields(feature):
                if n == 2:
                    tags = _packed(value)
                elif n == 4:
                    geometry = _packed(value)
            props = {keys[tags[k]]: values[tags[k + 1]] for k in range(0, len(tags), 2)}
            total = props.get("total", 0)
            x = y = k = 0
            while k < len(geometry):
                command, count = geometry[k] & 7, geometry[k] >> 3
                k += 1
                if command != 1:  # MoveTo is the only command a point uses
                    break
                for _ in range(count):
                    x += _zigzag(geometry[k])
                    y += _zigzag(geometry[k + 1])
                    k += 2
                    yield x, y, total, extent


def _get(url, retries=6):
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(url, timeout=90) as resp:
                return resp.read() if resp.status == 200 else b""
        except urllib.error.HTTPError as e:
            if attempt == retries - 1:
                raise
            retry_after = e.headers.get("Retry-After")
            time.sleep(float(retry_after) if retry_after and retry_after.isdigit() else 2.0 * (attempt + 1))
        except Exception:
            if attempt == retries - 1:
                raise
            time.sleep(1.5 * (attempt + 1))


def tile_span(z):
    """Tile width in degrees for EPSG:4326 (two tiles wide at zoom 0)."""
    return 180.0 / 2 ** z


def tiles_for(macro, z=ZOOM):
    w = tile_span(z)
    xs = range(int((macro["lon"][0] + 180) // w), int((macro["lon"][1] + 180) // w) + 1)
    ys = range(int((90 - macro["lat"][1]) // w), int((90 - macro["lat"][0]) // w) + 1)
    return [(x, y) for x in xs for y in ys]


def grid_shape(macro):
    return (round((macro["lat"][1] - macro["lat"][0]) / STEP),
            round((macro["lon"][1] - macro["lon"][0]) / STEP))


def bin_tile(grid, macro, tile, x, y, z=ZOOM):
    """Add one tile's point counts into the macro grid (row 0 = southern edge)."""
    w = tile_span(z)
    for px, py, total, extent in decode_points(tile):
        if not (0 <= px < extent and 0 <= py < extent):
            continue  # tile buffer: that point belongs to the neighbouring tile
        lon = -180 + x * w + (px + 0.5) / extent * w
        lat = 90 - y * w - (py + 0.5) / extent * w
        i = int((lat - macro["lat"][0]) // STEP)
        j = int((lon - macro["lon"][0]) // STEP)
        if 0 <= i < grid.shape[0] and 0 <= j < grid.shape[1]:
            grid[i, j] += total


def count_grid(macro, taxon_key, years, workers=4, datasets=()):
    params = urllib.parse.urlencode([
        ("srs", "EPSG:4326"), (gbif_taxon_param(taxon_key), taxon_key),
        # Human observations only, as in the season curves: specimens carry
        # herbarium-campaign bias and are not the population the app serves.
        ("basisOfRecord", "HUMAN_OBSERVATION"), ("year", years), ("mode", "GEO_CENTROID"),
        # Finds only: some surveys also publish every species they looked for and did not find.
        ("occurrenceStatus", "PRESENT"),
    ] + [("datasetKey", d) for d in datasets])
    grid = np.zeros(grid_shape(macro))
    tiles = tiles_for(macro)
    with ThreadPoolExecutor(max_workers=workers) as ex:
        bodies = ex.map(lambda t: _get(GBIF_TILE.format(z=ZOOM, x=t[0], y=t[1]) + "?" + params), tiles)
        for (x, y), body in zip(tiles, bodies):
            if body:
                bin_tile(grid, macro, body, x, y)
    return grid


# --- Prior maths -----------------------------------------------------------

def lat_centers(macro):
    return macro["lat"][0] + (np.arange(grid_shape(macro)[0]) + 0.5) * STEP


def smooth_counts(grid, lats, sigma_km=SIGMA_KM, step=STEP):
    """Gaussian kernel-weighted record counts; the lon sigma widens with latitude."""
    sy = sigma_km / (KM_PER_DEG * step)
    out = gaussian_filter1d(grid.astype(float), sy, axis=0, mode="constant")
    for r, lat in enumerate(lats):
        sx = sy / max(math.cos(math.radians(lat)), 0.2)
        # gaussian_filter1d averages; the kernel mass turns that back into a count.
        out[r] = gaussian_filter1d(out[r], sx, mode="constant") * (2 * math.pi * sy * sx)
    return out


def near_counts(grid, lats, km=RECORDED_KM):
    """Records within ±km of each cell (a box; its width in cells grows with latitude)."""
    rows = 2 * round(km / (KM_PER_DEG * STEP)) + 1
    out = uniform_filter1d(grid.astype(float), rows, axis=0, mode="constant") * rows
    for r, lat in enumerate(lats):
        cols = 2 * round(km / (KM_PER_DEG * STEP * max(math.cos(math.radians(lat)), 0.2))) + 1
        out[r] = uniform_filter1d(out[r], cols, mode="constant") * cols
    return out


def local_evidence(target, background, typical, lats):
    """uint8 per cell from raw counts: 2 = the species has a record within RECORDED_KM;
    1 = it has none, though its kingdom's records there would have held LOOKED_RECORDS of
    it at `typical` share; 0 = none, and too few records to tell."""
    looked = near_counts(background, lats) * typical >= LOOKED_RECORDS
    return np.select([near_counts(target, lats) >= 0.5, looked], [2, 1], 0).astype(np.uint8)


def possibility(target, background):
    """P(no more than `target` records | the species grows here at TOLERANCE x its typical share).

    A frequency would punish places where people record plants or fungi less; this
    only says no where the looking was thorough enough that the species would have
    turned up. `typical` is the share seen by the median record, so a sparse cell
    with one lucky record cannot inflate it.
    """
    typical = typical_share(target, background)
    if typical is None:
        return None
    return gammaincc(target + 1, background * TOLERANCE * typical)


def typical_share(target, background):
    """The species' share of its kingdom's records, as seen by its median record."""
    present = (target >= 1) & (background > 0)
    if not present.any():
        return None
    share, weight = target[present] / background[present], target[present]
    order = np.argsort(share)
    return share[order][np.searchsorted(np.cumsum(weight[order]), weight.sum() / 2)]


def casual_presence(target, background):
    """Proof from casual records that the species grows here, in [0, 1].

    P(fewer casual records than observed | it grew here at only RESCUE_SHARE x its
    typical casual share). No records, or too little looking to tell, gives 0: this
    can lift a prior, never lower one.
    """
    typical = typical_share(target, background)
    if typical is None:
        return np.zeros_like(target)
    return np.where(target > 0, gammaincc(np.maximum(target, 1e-12), background * RESCUE_SHARE * typical), 0.0)


def own_share_possibility(raw, target, background, split_column):
    """possibility() with each side of `split_column` held to its own typical share; 0 on a
    side with fewer than OWN_SHARE_RECORDS records, which has no share to speak of."""
    out = np.zeros_like(target)
    for side in (np.s_[:, :split_column], np.s_[:, split_column:]):
        if raw[side].sum() < OWN_SHARE_RECORDS:
            continue
        own = possibility(target[side], background[side])
        if own is not None:
            out[side] = own
    return out


def range_prior(targets, backgrounds, own_local=None):
    """Prior in [0, 1] from smoothed counts at each scale, local first (SCALES_KM or a macro's own).

    The wider tests rule out ground with no records anywhere near it. They may not
    overrule records nearby, or they would average a mountain population away with
    the lowlands around it; the blend keeps that hand-over free of edges. `own_local`
    (own_share_possibility) can lift the local test, so it too only counts near records.
    """
    local, *wider = (possibility(t, b) for t, b in zip(targets, backgrounds))
    if local is None or any(w is None for w in wider):
        return None
    lifted = local if own_local is None else np.maximum(local, own_local)
    nearby = np.clip(targets[0], 0, 1)
    return nearby * lifted + (1 - nearby) * np.minimum(local, np.minimum.reduce(wider))


def kingdom_key(taxon_key):
    return json.loads(_get(GBIF_SPECIES.format(key=taxon_key)))["kingdomKey"]


def build_macro(macro, taxon_map, years, workers=4):
    """({species: prior grid}, {species: local_evidence grid}) for one macro region; species
    without evidence are left out."""
    lats = lat_centers(macro)
    scales = macro.get("scales_km", SCALES_KM)
    raw_backgrounds, backgrounds, casual_backgrounds, priors, local = {}, {}, {}, {}, {}
    for species, keys in taxon_map.items():
        kingdom = kingdom_key(keys[0])
        if kingdom not in backgrounds:
            raw_bg = raw_backgrounds[kingdom] = count_grid(macro, kingdom, years, workers)
            backgrounds[kingdom] = [smooth_counts(raw_bg, lats, s) for s in scales]
            casual_backgrounds[kingdom] = smooth_counts(
                count_grid(macro, kingdom, years, workers, CASUAL_DATASETS), lats)
        raw = sum(count_grid(macro, k, years, workers) for k in keys)
        # A few records on a well-observed continent is evidence of rarity, so even
        # 20 records get a prior. None at all more likely means a wrong taxon key.
        if not raw.sum():
            print(f"  [warn] {species}: no GBIF records -- check rangePrior.taxonKeys; no prior")
            continue
        targets = [smooth_counts(raw, lats, s) for s in scales]
        own_local = None
        if "split_lon" in macro:
            column = round((macro["split_lon"] - macro["lon"][0]) / STEP)
            own_local = own_share_possibility(raw, targets[0], backgrounds[kingdom][0], column)
        prior = range_prior(targets, backgrounds[kingdom], own_local)
        if prior is None:
            print(f"  {species:22s} {int(raw.sum()):7d} records  SKIP (no cell with a record)")
            continue
        casual = smooth_counts(sum(count_grid(macro, k, years, workers, CASUAL_DATASETS) for k in keys), lats)
        presence = casual_presence(casual, casual_backgrounds[kingdom])
        priors[species] = np.maximum(prior, presence)
        local[species] = local_evidence(raw, raw_backgrounds[kingdom],
                                        typical_share(targets[0], backgrounds[kingdom][0]), lats)
        print(f"  {species:22s} {int(raw.sum()):7d} records  "
              f"land cells >0.5: {np.mean(priors[species] > 0.5):.0%}  "
              f"lifted by casual records: {np.mean(presence - prior > 0.1):.1%}")
    return priors, local


def method_of(macro):
    """METHOD, plus any wider scale the macro adds: changing that scale rebuilds its file."""
    return METHOD + "".join(f"+{km:g}km" for km in macro.get("scales_km", SCALES_KM)[len(SCALES_KM):])


def to_npz(macro, priors, taxa, local):
    buf = io.BytesIO()
    species = sorted(priors)
    np.savez_compressed(
        buf, lat0=macro["lat"][0], lon0=macro["lon"][0], step=STEP,
        species=np.array(species), taxa=json.dumps(taxa, sort_keys=True), method=method_of(macro),
        priors=np.stack([np.rint(priors[s] * 255).astype(np.uint8) for s in species]),
        local=np.stack([local[s] for s in species]),
    )
    return buf.getvalue()


# --- Entry point -----------------------------------------------------------

def _curves():
    # The season-curve tool owns the R2/env helpers this build shares.
    import build_season_curves as curves
    return curves


def save(payload, dest):
    curves = _curves()
    if curves.is_remote_path(dest):
        key = urllib.parse.urlparse(dest).path.lstrip("/")
        client = curves.boto3.client(
            "s3",
            endpoint_url=curves.get_required_env("R2_ENDPOINT_URL"),
            aws_access_key_id=curves.get_required_env("R2_ACCESS_KEY_ID"),
            aws_secret_access_key=curves.get_required_env("R2_SECRET_ACCESS_KEY"),
        )
        client.put_object(Bucket=curves.get_required_env("R2_BUCKET_NAME"), Key=key,
                          Body=payload, ContentType="application/octet-stream")
        print(f"  uploaded to R2: {dest}")
    else:
        Path(dest).parent.mkdir(parents=True, exist_ok=True)
        Path(dest).write_bytes(payload)
        print(f"  wrote local: {dest}")


def macro_taxa(macro):
    """{species: GBIF keys} for the species available in one macro region."""
    available = set().union(*(get_region_species(r) for r in macro["regions"]))
    return {sp: keys for sp, keys in get_range_taxon_map().items() if sp in available}


def built_from_other_inputs(raw, taxa, macro=None):
    """True when a published file was built by another method or from other species or keys."""
    with np.load(io.BytesIO(raw)) as z:
        if "taxa" not in z or "method" not in z or str(z["method"]) != method_of(macro or {}):
            return True
        return json.loads(str(z["taxa"])) != json.loads(json.dumps(taxa))


def needs_rebuild():
    """Missing from R2, built in an earlier quarter, or built from other inputs -> rebuild.

    The last case means a manifest change (a species added, a key corrected) or a
    change of METHOD reaches the map on the next run instead of the next quarter.
    """
    curves = _curves()
    today_q = curves._quarter_index(date.today())
    for macro in MACROS.values():
        url = curves.get_required_env(macro["env"])
        lm = curves.r2_last_modified(url)
        if lm is None or curves._quarter_index(lm.date()) < today_q:
            return True
        if built_from_other_inputs(curves.r2_fetch(url), macro_taxa(macro), macro):
            print(f"[gate] {url} was built by another method or from other taxon keys -> building")
            return True
    print("[gate] range priors present, current and built this quarter -> skipping (use --force to rebuild)")
    return False


def run(years=None, local_only=False, out_dir=".", force=False, workers=4):
    curves = _curves()
    curves.load_dotenv(_ROOT / ".env")
    curves.load_dotenv(_ROOT / ".env.secret")
    if not local_only and not force and not needs_rebuild():
        return
    # The current year stays out so QA, which scores this year's sightings, is not
    # graded on its own training data.
    years = years or f"1990,{_THIS_YEAR - 1}"
    for code, macro in MACROS.items():
        taxa = macro_taxa(macro)
        print(f"[{code}] building range priors for {len(taxa)} species ({years})...")
        priors, local = build_macro(macro, taxa, years, workers)
        dest = (str(Path(out_dir) / f"{code}_range_priors.npz") if local_only
                else curves.get_required_env(macro["env"]))
        save(to_npz(macro, priors, taxa, local), dest)


def run_safely():
    """Scheduler hook: a failed prior build must never fail the scoring run."""
    try:
        run()
    except Exception as e:
        print(f"[warn] range prior build failed: {e}; scoring keeps the last published priors")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--years", help="GBIF year range (default: 1990 to last year)")
    ap.add_argument("--local-only", action="store_true", help="write to --out-dir instead of R2")
    ap.add_argument("--out-dir", default=".")
    ap.add_argument("--force", action="store_true", help="rebuild even if built this quarter")
    ap.add_argument("--workers", type=int, default=4, help="parallel GBIF tile fetches")
    args = ap.parse_args()
    run(args.years, args.local_only, args.out_dir, args.force, args.workers)


if __name__ == "__main__":
    main()
