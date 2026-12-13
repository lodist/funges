"""The cold floor: after a week colder than almost every find of a species, it is not fruiting."""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend" / "tools"))
import forecast_pipeline as fp  # noqa: E402
import fit_cold_floor as fc  # noqa: E402


def test_a_week_colder_than_almost_every_find_closes_the_score():
    week = np.array([-5.5, 1.4, 3.25, 5.1, 12.0, np.nan])
    assert np.allclose(fp.cold_floor(week, [1.4, 5.1]), [0.0, 0.0, 0.5, 1.0, 1.0, 1.0])
    assert fp.cold_floor(week, None) == 1.0


def test_each_species_gets_its_own_line_in_each_region_s_stored_terms():
    finds = pd.DataFrame({"species": ["porcini"] * 1000 + ["oyster"] * 1000 + ["rare"] * 10,
                          "temp_1_7": np.r_[np.linspace(1.0, 20.0, 1000), np.linspace(-7.0, 15.0, 1000), np.zeros(10)]})
    lines = fc.lines(finds)
    assert set(lines) == {"porcini", "oyster"}                     # too few finds: no line
    assert lines["porcini"][0] < lines["porcini"][1] < 1.3          # the 0.1% and the 1%
    assert lines["oyster"][1] < 0                                   # a winter species fruits in frost
    assert fc.in_stored_terms((1.0, 6.0), (1.0, 1.0)) == [0.0, 5.0]   # stored reads a degree colder
