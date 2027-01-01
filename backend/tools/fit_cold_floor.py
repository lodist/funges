#!/usr/bin/env python3
"""Each mushroom's cold line: the last-7-day mean temperature below which it is (almost) never
found, from the training table's finds (build_training_table.py: ERA5, the day of each find).

The score fades from the 1% of a species' finds' temperatures down to nothing at the 0.1%
(forecast_pipeline.cold_floor). Per species, since winter species really fruit in the cold: 1% of
porcini finds came after a week below about 5 °C, 1% of oyster mushroom finds below about -2 °C.
Written into species_scoring.json in each region's stored-temperature terms (the stored mean runs
up to about a degree colder than ERA5's: era5_training/stored_corrections.json) as cold_floor.

Where the cold floor reads the air at the place's forest (forest_air.REGIONS), cold_floor_air is the
line in true temperatures at that height: the finds made there, each moved from the ground of its
ERA5 cell to its place's forest. Its zero lies AIR_ZERO_BELOW lower. Then shipped to R2: commit
backend/generated/on_r2.json.

    python backend/tools/fit_cold_floor.py
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import forest_air  # noqa: E402
import r2  # noqa: E402
from bloom import LAPSE  # noqa: E402

TRAINING = Path(__file__).resolve().parents[3] / "era5_training"
# ERA5's ground (m), 721 x 1440 cells from 90° N and 0° E: geopotential_at_surface / 9.80665 of
# storage.googleapis.com/gcp-public-data-arco-era5/ar/full_37-1h-0p25deg-chunk-1.zarr-v3.
GROUND = TRAINING / "era5_ground.npy"
QUANTILES = (0.001, 0.01)  # nothing at the 0.1% of its finds' temperatures, all of it from the 1%
MIN_FINDS = 300            # a species with fewer keeps no line
# °C the zero lies lower on the true air: few finds in a cold week is partly few people walking, and against
# perennial brackets logged on the same walks Europe's finds go on below their 0.1%. The stored temperature reads
# cold weeks too warm, which hid it, so cold_floor keeps its zero (funges-lab/qa/cold-floor-air-2026-12-15).
AIR_ZERO_BELOW = 3.0


def finds(out):
    """Each find's last-7-day mean temperature (offset 0 is the find's day), with the rows of the
    species added since the table was built (fit_fruiting.table_files)."""
    import pyarrow.dataset as ds   # reads past the table's empty files, which have no columns
    files = sorted((out / "training").glob("*.parquet")) + sorted(out.glob("added/*/training/*.parquet"))
    table = ds.dataset([str(f) for f in files], format="parquet").to_table(
        columns=["species", "temp_1_7", "region", "Location_Id", "cell_lat", "cell_lon"],
        filter=ds.field("offset") == 0).to_pandas()
    return table[table.species != "placebo"].dropna(subset=["temp_1_7"])


def lines(table, below=0.0):
    """{species: (zero, full)} in ERA5's terms, the zero `below` °C under its quantile, for species with
    MIN_FINDS finds."""
    return {species: tuple(float(v) for v in np.quantile(t.temp_1_7, QUANTILES) - (below, 0.0))
            for species, t in table.groupby("species") if len(t) >= MIN_FINDS}


def at_forests(table, ground):
    """The finds in forest_air.REGIONS, their temperature moved at LAPSE from the ground of their ERA5 cell to their
    place's forest (its coordinates end its Location_Id). At 0.4 °C per 100 m the lines differ by
    0.2 °C at most (bronze bolete's upper one by 0.5)."""
    here = table[table.region.isin(forest_air.REGIONS)]
    place = here.Location_Id.str.rsplit("_", n=2, expand=True)
    row, column = np.rint((90 - here.cell_lat) * 4).astype(int), np.rint(here.cell_lon % 360 * 4).astype(int) % 1440
    gap = forest_air.forest_heights(place[1], place[2]) - ground[row, column]
    return here.assign(temp_1_7=here.temp_1_7 - LAPSE * gap).dropna(subset=["temp_1_7"])


def in_stored_terms(lines_era5, correction):
    """ERA5 temperatures as the stored ones that read like them: ERA5 = a + b x stored."""
    a, b = correction
    return [round((value - a) / b, 1) for value in lines_era5]


def main():
    table = finds(TRAINING)
    era5, air = lines(table), lines(at_forests(table, np.load(GROUND)), AIR_ZERO_BELOW)
    corrections = json.loads((TRAINING / "stored_corrections.json").read_text(encoding="utf-8"))
    path = r2.generated(r2.GENERATED / "species_scoring.json")
    scoring = json.loads(path.read_text(encoding="utf-8"))
    for species, regions in scoring.items():
        for region, params in regions.items():
            params.pop("cold_floor", None)
            params.pop("cold_floor_air", None)
            if species in era5:
                correction = corrections.get(region, {}).get("Temperature (C)", (0.0, 1.0))
                params["cold_floor"] = in_stored_terms(era5[species], correction)
            if species in air and region in forest_air.REGIONS:
                params["cold_floor_air"] = [round(value, 1) for value in air[species]]
    for species, (zero, full) in sorted(era5.items()):
        at = "" if species not in air else ", at Europe's forests {:5.1f} and {:5.1f} °C".format(*air[species])
        print(f"{species:22s} nothing at {zero:5.1f} °C, all from {full:5.1f} °C (ERA5){at}")
    path.write_text(json.dumps(scoring, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    r2.ship(path)


if __name__ == "__main__":
    main()
