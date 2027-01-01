#!/usr/bin/env python3
"""Each mushroom's and plant's local-records factors: how much less often it is found, for the
same looking, where it has no GBIF record within RECORDED_KM than near one
(build_range_priors.local_evidence).

The range prior rules a species out only where its kingdom is recorded at 50 and 150 km so much
that even a rare population would show, so ground with no record of it nearby passes. Later finds
say that is too generous for most mushrooms and plants. Two kinds of such ground, each with its
own factor:
  too few records  too few of its kingdom recorded within RECORDED_KM to tell: no record means little
  looked, none     enough recorded there that it would have shown at its typical share: likely
                   not growing there, even if it does in the wider area (a grassland species
                   deep in a forest)
Scoring multiplies the score by them (range_prior.local_records_values).

The looking is all records of its kingdom (fungi or plants) of the same years, as in the range
prior. (The perennial brackets of the fruiting fits are northern species: per 1,000 fungi records
there are 0.3 to 2 of them in the US south of 42° N and 36 north of it, so they miss the looking in
the south.) Per region and species, records before SPLIT give the local evidence, and its finds
from SPLIT to last year are compared:

    factor = (finds / kingdom records on that ground) / (finds / kingdom records near its records)

each kingdom record weighted by the range and host priors at its cell, so ground they already lower
is not lowered twice. Clipped to [FLOOR, 1]: a species found as often away from its records keeps
its score, and none loses more than half (as with the habitat factor). Ground that would expect
fewer than MIN_EXPECTED finds keeps 1, as does a species with fewer near its records (one find
there would set the rate for all its ground: the black truffle). Written into species_scoring.json
as local_records = [too few records, looked, none] and shipped to R2: commit
backend/generated/on_r2.json.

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
# GBIF kingdom key (fungi, plants) and the catalog categories its records are the looking for.
KINGDOMS = {5: {"mushroom"}, 6: {"plant", "berry", "nut", "flower"}}
HOST_COVER = {"EU": "EU_HOST_COVER", "US": "US_HOST_COVER"}
# The macros whose factors were tested on later finds: a new one keeps its species' scores
# until its own test.
FITTED = ("EU", "US", "ANZ")


def catalog(categories):
    return {p.parent.name for p in (ROOT / "content" / "species").glob("*/species.json")
            if json.loads(p.read_text(encoding="utf-8"))["catalog"].get("category") in categories}


def fetch(env):
    curves = brp._curves()
    url = curves.get_required_env(env)
    return curves.r2_fetch(url) if curves.is_remote_path(url) else Path(url).read_bytes()


def counts(macro, keys, years):
    return sum(brp.count_grid(macro, k, years) for k in keys)


def fit_macro(code, split, last, species, kingdom):
    """{(species, region): (finds near its records, [(factor or None, finds, expected finds) for too
    few records, looked, none])}, `kingdom`'s records being the looking."""
    macro = brp.MACROS[code]
    lats = brp.lat_centers(macro)
    rows, cols = brp.grid_shape(macro)
    cells = pd.DataFrame({"Latitude": np.repeat(lats, cols),
                          "Longitude": np.tile(macro["lon"][0] + (np.arange(cols) + 0.5) * brp.STEP, rows)})
    region = np.array([infer_region(lon, lat) for lat, lon in zip(cells.Latitude, cells.Longitude)])
    looking = counts(macro, [kingdom], f"{split},{last}").ravel()
    priors = load_range_priors(fetch(macro["env"]))
    cover = load_host_cover(fetch(HOST_COVER[code])) if code in HOST_COVER else None
    params = {r: get_species_params(r) for r in macro["regions"]}
    records = counts(macro, [kingdom], f"1990,{split - 1}")
    background = brp.smooth_counts(records, lats)
    out = {}
    for sp, keys in brp.macro_taxa(macro).items():
        if sp not in species:
            continue
        before = counts(macro, keys, f"1990,{split - 1}")
        typical = brp.typical_share(brp.smooth_counts(before, lats), background)
        if typical is None:
            continue
        state = brp.local_evidence(before, records, typical, lats).ravel()
        finds = counts(macro, keys, f"{split},{last}").ravel()
        for reg in macro["regions"]:
            p = params[reg].get(sp)
            if p is None:
                continue
            here = region == reg
            weight = looking * grid_values(cells, priors.get(sp))
            if cover is not None and p.get("hosts"):
                weight = weight * grid_values(cells, host_prior(cover, p["hosts"]))
            f = [finds[here & (state == c)].sum() for c in (0, 1, 2)]
            w = [weight[here & (state == c)].sum() for c in (0, 1, 2)]
            rate = f[2] / w[2] if w[2] else 0.0
            out[sp, reg] = f[2], [
                (float(np.clip(f[c] / (rate * w[c]), FLOOR, 1.0)) if min(f[2], rate * w[c]) >= MIN_EXPECTED else None,
                 f[c], rate * w[c]) for c in (0, 1)]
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
    for code in FITTED:
        for kingdom, categories in KINGDOMS.items():
            fits.update(fit_macro(code, args.split, args.last, catalog(categories), kingdom))
    for (sp, reg), (near, classes) in sorted(fits.items(), key=lambda kv: kv[0][::-1]):
        print(f"{reg:4} {sp:22} finds near records {near:7.0f}" + "".join(
            f" | {name} {found:5.0f} of {expected:7.1f} -> {'-' if factor is None else f'{factor:.2f}'}"
            for name, (factor, found, expected) in zip(("too few records", "looked, none"), classes)))
    if args.dry_run:
        return
    path = r2.generated(r2.GENERATED / "species_scoring.json")
    scoring = json.loads(path.read_text(encoding="utf-8"))
    for species, regions in scoring.items():
        for region, p in regions.items():
            p.pop("local_records", None)
            factors = [1.0 if f is None else round(f, 2) for f, _, _ in fits.get((species, region), (0, []))[1]]
            if factors and min(factors) < 1:
                p["local_records"] = factors
    path.write_text(json.dumps(scoring, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    r2.ship(path)


if __name__ == "__main__":
    main()
