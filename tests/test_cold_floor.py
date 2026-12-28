"""The cold floor: after a week colder than almost every find of a species, it is not fruiting."""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend" / "tools"))
import forecast_pipeline as fp  # noqa: E402
import fit_cold_floor as fc  # noqa: E402
import forest_air  # noqa: E402


def test_a_week_colder_than_almost_every_find_closes_the_score():
    week = np.array([-5.5, 1.4, 3.25, 5.1, 12.0, np.nan])
    assert np.allclose(fp.cold_floor(week, [1.4, 5.1]), [0.0, 0.0, 0.5, 1.0, 1.0, 1.0])
    assert fp.cold_floor(week, None) == 1.0


def test_a_week_with_missing_days_is_read_from_the_days_it_has():
    lags = {f"Temperature (C)_{d}days_ago": [-20.0, np.nan, 4.0] if d < 3 else [-20.0, np.nan, np.nan]
            for d in range(1, 8)}
    df = pd.DataFrame({"Temperature (C)": [-30.0, -25.0, 10.0], **lags}, index=[7, 8, 9])
    assert np.allclose(fp.week_temperature(df), [-20.0, -25.0, 4.0])   # full, none (the day), two days
    assert fp.cold_floor(fp.week_temperature(df), [-8.6, -3.4]).max() == 1.0
    assert fp.cold_floor(fp.week_temperature(df), [-8.6, -3.4])[1] == 0.0   # a first night in frost


def test_each_species_gets_its_own_line_in_each_region_s_stored_terms():
    finds = pd.DataFrame({"species": ["porcini"] * 1000 + ["oyster"] * 1000 + ["rare"] * 10,
                          "temp_1_7": np.r_[np.linspace(1.0, 20.0, 1000), np.linspace(-7.0, 15.0, 1000), np.zeros(10)]})
    lines = fc.lines(finds)
    assert set(lines) == {"porcini", "oyster"}                     # too few finds: no line
    assert lines["porcini"][0] < lines["porcini"][1] < 1.3          # the 0.1% and the 1%
    assert lines["oyster"][1] < 0                                   # a winter species fruits in frost
    lower = fc.lines(finds, fc.AIR_ZERO_BELOW)["porcini"]           # the line the true air is read on
    assert np.allclose(lower, (lines["porcini"][0] - 3.0, lines["porcini"][1]))
    assert fc.in_stored_terms((1.0, 6.0), (1.0, 1.0)) == [0.0, 5.0]   # stored reads a degree colder


def test_a_find_s_temperature_moves_from_its_era5_cell_to_its_forest(tmp_path, monkeypatch):
    heights = tmp_path / "forest_heights_EU.parquet"
    pd.DataFrame({"lat": [46.26, 52.5], "lon": [9.0, -0.15], "forest_m": [1100.0, 20.0]}).to_parquet(heights)
    monkeypatch.setattr(forest_air, "HEIGHTS", heights)
    ground = np.zeros((721, 1440))
    ground[int((90 - 46.25) * 4), 9 * 4] = 1500.0
    ground[int((90 - 52.5) * 4), int(359.75 * 4)] = 60.0      # the cell at 0.25° W
    finds = pd.DataFrame({"species": "porcini", "region": ["SE", "NE", "SE", "USE"], "temp_1_7": [3.0, 8.0, 5.0, 9.0],
                          "Location_Id": ["Bellinzona_46.260_9.000", "St_Neots_52.500_-0.150", "Gone_10.000_10.000",
                                          "Boone_36.000_-81.000"],
                          "cell_lat": [46.25, 52.5, 10.0, 36.0], "cell_lon": [9.0, -0.25, 10.0, -81.0]})
    moved = fc.at_forests(finds, ground)                       # America's, and a place not listed, are left out
    assert np.allclose(moved["temp_1_7"], [3.0 + 0.0065 * 400, 8.0 + 0.0065 * 40])
