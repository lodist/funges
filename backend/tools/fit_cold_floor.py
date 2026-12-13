#!/usr/bin/env python3
"""Each mushroom's cold line: the last-7-day mean temperature below which it is (almost) never
found, from the training table's finds (build_training_table.py: ERA5, the day of each find).

The score fades from the 1% of a species' finds' temperatures down to nothing at the 0.1%
(forecast_pipeline.cold_floor). Per species, since winter species really fruit in the cold: 1% of
porcini finds came after a week below about 5 °C, 1% of oyster mushroom finds below about -2 °C.
Written into species_scoring.json in each region's stored-temperature terms (the stored mean runs
up to about a degree colder than ERA5's: era5_training/stored_corrections.json), then shipped to
R2: commit backend/generated/on_r2.json.

    python backend/tools/fit_cold_floor.py
"""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import r2  # noqa: E402

TRAINING = Path(__file__).resolve().parents[3] / "era5_training"
QUANTILES = (0.001, 0.01)  # nothing at the 0.1% of its finds' temperatures, all of it from the 1%
MIN_FINDS = 300            # a species with fewer keeps no line


def finds(out):
    """Each find's last-7-day mean temperature (offset 0 is the find's day), with the rows of the
    species added since the table was built (fit_fruiting.table_files)."""
    import pyarrow.dataset as ds   # reads past the table's empty files, which have no columns
    files = sorted((out / "training").glob("*.parquet")) + sorted(out.glob("added/*/training/*.parquet"))
    table = ds.dataset([str(f) for f in files], format="parquet").to_table(
        columns=["species", "temp_1_7"], filter=ds.field("offset") == 0).to_pandas()
    return table[table.species != "placebo"].dropna(subset=["temp_1_7"])


def lines(table):
    """{species: (zero, full)} in ERA5's terms, for species with MIN_FINDS finds."""
    return {species: tuple(float(v) for v in np.quantile(t.temp_1_7, QUANTILES))
            for species, t in table.groupby("species") if len(t) >= MIN_FINDS}


def in_stored_terms(lines_era5, correction):
    """ERA5 temperatures as the stored ones that read like them: ERA5 = a + b x stored."""
    a, b = correction
    return [round((value - a) / b, 1) for value in lines_era5]


def main():
    era5 = lines(finds(TRAINING))
    corrections = json.loads((TRAINING / "stored_corrections.json").read_text(encoding="utf-8"))
    path = r2.generated(r2.GENERATED / "species_scoring.json")
    scoring = json.loads(path.read_text(encoding="utf-8"))
    for species, regions in scoring.items():
        for region, params in regions.items():
            params.pop("cold_floor", None)
            if species in era5:
                correction = corrections.get(region, {}).get("Temperature (C)", (0.0, 1.0))
                params["cold_floor"] = in_stored_terms(era5[species], correction)
    for species, (zero, full) in sorted(era5.items()):
        print(f"{species:22s} nothing at {zero:5.1f} °C, all from {full:5.1f} °C (ERA5)")
    path.write_text(json.dumps(scoring, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    r2.ship(path)


if __name__ == "__main__":
    main()
