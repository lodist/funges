#!/usr/bin/env python3
"""Each mushroom's local-records factor: how much less often it is found, for the same looking,
where it has no GBIF record within RECORDED_KM (build_range_priors.recorded_near) than near one.

The range prior rules a species out only where people recorded many fungi and never it, so ground
with too few fungi records passes. Later finds say that is too generous for most mushrooms: there
they are found per walk a fraction as often as near their records. Scoring multiplies the score
there by this factor (range_prior.local_records_values).

Walks are counted with perennial brackets (the fruiting fits' placebo, logged wherever people walk,
all year). Per region and species, records before SPLIT mark where it was recorded, and its finds
from SPLIT to last year are compared:

    factor = (finds / walks with no record near) / (finds / walks near one)

each walk weighted by the range and host priors at its cell, so ground they already lower is not
lowered twice. Clipped to [FLOOR, 1]: a species found as often away from its records keeps its
score, and none loses more than half (as with the habitat factor). One whose unrecorded ground
would expect fewer than MIN_EXPECTED finds keeps no factor. Written into species_scoring.json as
local_records and shipped to R2: commit backend/generated/on_r2.json.

    python backend/tools/fit_local_records.py [--split 2023] [--dry-run]
"""
import argparse
import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "backend" / "tools")]
import build_range_priors as brp  # noqa: E402
import r2  # noqa: E402
from range_prior import grid_values, host_prior, load_host_cover, load_range_priors  # noqa: E402
from species_registry import get_species_params, infer_region  # noqa: E402

FLOOR = 0.5
MIN_EXPECTED = 20
# The placebo of scripts/qa_weather_skill.py (not imported: it loads pyarrow before LightGBM).
PLACEBO_KEYS = [8068867, 2542395, 2549834, 10825597]
HOST_COVER = {"EU": "EU_HOST_COVER", "US": "US_HOST_COVER"}  # ANZ has no host map


def mushrooms():
    return {p.parent.name for p in (ROOT / "content" / "species").glob("*/species.json")
            if json.loads(p.read_text(encoding="utf-8"))["catalog"].get("category") == "mushroom"}


def fetch(env):
    curves = brp._curves()
    url = curves.get_required_env(env)
    return curves.r2_fetch(url) if curves.is_remote_path(url) else Path(url).read_bytes()


def counts(macro, keys, years):
    return sum(brp.count_grid(macro, k, years) for k in keys)


def fit_macro(code, split, last, species):
    """{(species, region): (factor or None, finds near records, finds away, expected away)}."""
    macro = brp.MACROS[code]
    lats = brp.lat_centers(macro)
    rows, cols = brp.grid_shape(macro)
    cells = pd.DataFrame({"Latitude": np.repeat(lats, cols),
                          "Longitude": np.tile(macro["lon"][0] + (np.arange(cols) + 0.5) * brp.STEP, rows)})
    region = np.array([infer_region(lon, lat) for lat, lon in zip(cells.Latitude, cells.Longitude)])
    walks = counts(macro, PLACEBO_KEYS, f"{split},{last}").ravel()
    priors = load_range_priors(fetch(macro["env"]))
    cover = load_host_cover(fetch(HOST_COVER[code])) if code in HOST_COVER else None
    params = {r: get_species_params(r) for r in macro["regions"]}
    out = {}
    for sp, keys in brp.macro_taxa(macro).items():
        if sp not in species:
            continue
        near = brp.recorded_near(counts(macro, keys, f"1990,{split - 1}"), lats).ravel() > 0
        finds = counts(macro, keys, f"{split},{last}").ravel()
        for reg in macro["regions"]:
            p = params[reg].get(sp)
            if p is None:
                continue
            here = region == reg
            weight = walks * grid_values(cells, priors.get(sp))
            if cover is not None and p.get("hosts"):
                weight = weight * grid_values(cells, host_prior(cover, p["hosts"]))
            f_near, f_away = finds[here & near].sum(), finds[here & ~near].sum()
            w_near, w_away = weight[here & near].sum(), weight[here & ~near].sum()
            expected = f_near / w_near * w_away if w_near else 0.0
            factor = float(np.clip(f_away / expected, FLOOR, 1.0)) if expected >= MIN_EXPECTED else None
            out[sp, reg] = factor, f_near, f_away, expected
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--split", type=int, default=date.today().year - 3, help="first year of finds")
    ap.add_argument("--last", type=int, default=date.today().year - 1, help="last year of finds")
    ap.add_argument("--dry-run", action="store_true", help="print the factors, write nothing")
    args = ap.parse_args()
    curves = brp._curves()
    curves.load_dotenv(ROOT / ".env")
    curves.load_dotenv(ROOT / ".env.secret")
    fits = {}
    for code in brp.MACROS:
        fits.update(fit_macro(code, args.split, args.last, mushrooms()))
    for (sp, reg), (factor, near, away, expected) in sorted(fits.items(), key=lambda kv: kv[0][::-1]):
        print(f"{reg:4} {sp:22} finds near records {near:7.0f}, away {away:6.0f} of {expected:7.1f} expected"
              f" -> {'no factor' if factor is None else f'{factor:.2f}'}")
    if args.dry_run:
        return
    path = r2.generated(r2.GENERATED / "species_scoring.json")
    scoring = json.loads(path.read_text(encoding="utf-8"))
    for species, regions in scoring.items():
        for region, p in regions.items():
            p.pop("local_records", None)
            factor = fits.get((species, region), (None,))[0]
            if factor is not None:
                p["local_records"] = round(factor, 2)
    path.write_text(json.dumps(scoring, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    r2.ship(path)


if __name__ == "__main__":
    main()
