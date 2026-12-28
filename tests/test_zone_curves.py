from datetime import datetime
from types import SimpleNamespace

import numpy as np
import pytest

import build_season_curves as bsc


def test_generate_cells_tiles_bbox_inclusive_of_remainder():
    cells = bsc.generate_cells((0.0, 5.0), (0.0, 4.0), 2.0)
    # lat edges 0,2,4 -> 3 bands (0-2,2-4,4-5); lon edges 0,2,4 -> 2 cols (0-2,2-4)
    assert len(cells) == 3 * 2
    # last cell clamps to the bbox max, not 6/6
    assert cells[-1] == (4.0, 5.0, 2.0, 4.0)


def test_majority_zone_picks_most_common_label_in_cell():
    lats = np.array([1.0, 1.5, 1.2])
    lons = np.array([1.0, 1.1, 1.2])
    zones = np.array(["continental", "continental", "alpine"])
    cell = (0.0, 2.0, 0.0, 2.0)
    assert bsc.majority_zone_in_cell(cell, lats, lons, zones) == "continental"


def test_majority_zone_returns_none_for_empty_cell():
    lats = np.array([10.0])
    lons = np.array([10.0])
    zones = np.array(["continental"])
    cell = (0.0, 2.0, 0.0, 2.0)
    assert bsc.majority_zone_in_cell(cell, lats, lons, zones) is None


def test_sampling_boxes_are_the_bounds_of_each_regions_coordinates(monkeypatch):
    # Genoa, Seville and Athens score in South Europe (south of 47 N), Oslo in the north;
    # Denver in West US (west of 100 W), Boston and Miami in the east.
    coords = {
        "EU_STATIC_INFO": ([44.4, 37.4, 38.0, 59.9], [8.9, -6.0, 23.7, 10.8]),
        "US_STATIC_INFO": ([39.7, 42.4, 25.8], [-105.0, -71.1, -80.2]),
        "ANZ_STATIC_INFO": ([-33.9, -43.5], [151.2, 172.6]),  # Sydney, Christchurch
        # Moscow and Murmansk; a Karelian place on the Finnish border, which the ~3 km
        # outline gives North Europe
        "RU_STATIC_INFO": ([55.75, 68.97, 62.18], [37.6, 33.07, 30.64]),
    }
    monkeypatch.setattr(bsc, "load_static_coords", lambda env: (
        np.array(coords[env][0]), np.array(coords[env][1]), np.array(["z"] * len(coords[env][0]))))
    boxes = bsc.sampling_boxes()
    assert boxes["SE"] == {"lat": (37.4, 44.4), "lon": (-6.0, 23.7)}  # Spain and Liguria in
    assert boxes["NE"] == {"lat": (59.9, 59.9), "lon": (10.8, 10.8)}
    assert boxes["USW"] == {"lat": (39.7, 39.7), "lon": (-105.0, -105.0)}
    assert boxes["USE"] == {"lat": (25.8, 42.4), "lon": (-80.2, -71.1)}
    assert boxes["EU"] == {"lat": (37.4, 59.9), "lon": (-6.0, 23.7)}
    assert boxes["US"] == {"lat": (25.8, 42.4), "lon": (-105.0, -71.1)}
    assert boxes["ANZ"] == {"lat": (-43.5, -33.9), "lon": (151.2, 172.6)}
    assert boxes["RU"] == {"lat": (55.75, 68.97), "lon": (33.07, 37.6)}
    assert boxes["NE"] == {"lat": (59.9, 59.9), "lon": (10.8, 10.8)}  # not the border place's


def test_build_zone_curves_sums_cells_and_gates_on_min_total():
    months = {m: 0 for m in range(1, 13)}
    # continental: 2 cells, Boletus heavy in Aug(8); fungi flat -> ratio peaks Aug.
    sp_a = dict(months); sp_a[8] = 150
    sp_b = dict(months); sp_b[8] = 150
    fungi = {m: 100 for m in range(1, 13)}
    # temperate: a single sparse cell below min_total -> dropped.
    sp_sparse = dict(months); sp_sparse[8] = 5
    cell_results = [
        ("continental", {"mushroom": sp_a}, dict(fungi)),
        ("continental", {"mushroom": sp_b}, dict(fungi)),
        ("temperate",   {"mushroom": sp_sparse}, dict(fungi)),
    ]
    out = bsc.build_zone_curves(cell_results, low=0.8, high=1.2, min_total=200)
    assert "continental" in out                 # 300 sightings >= 200
    assert "mushroom" in out["continental"]
    assert "temperate" not in out               # 5 sightings < 200 -> gated out
    multiplier = out["continental"]["mushroom"]["multiplier"]
    assert multiplier[8] > multiplier[1]        # peak month scores higher
    assert abs(multiplier[8] - 1.2) < 1e-9      # ratio max -> high ceiling
    # The uncompressed ratio rides alongside, and unlike the multiplier it reaches 0 in a
    # dead month -- that is what lets the gate distinguish "dead" from "quiet".
    ratio = out["continental"]["mushroom"]["ratio"]
    assert abs(ratio[8] - 1.0) < 1e-9
    assert ratio[1] == 0.0


@pytest.mark.parametrize("built, rebuild", [
    ({}, False),                                                                   # all this quarter's
    ({"RU_ZONE_SEASON_CURVES": datetime(2026, 12, 19)}, False),                    # Russia's: by hand
    ({"RU_ZONE_SEASON_CURVES": None}, False),
    ({"US_ZONE_SEASON_CURVES": datetime(2026, 12, 31)}, True),
    ({"ANZ_ZONE_SEASON_CURVES": None}, True)])
def test_a_new_quarter_rebuilds_every_continent_but_russia(monkeypatch, built, rebuild):
    monkeypatch.setattr(bsc, "date", SimpleNamespace(today=lambda: datetime(2027, 1, 1).date()))
    monkeypatch.setattr(bsc, "get_required_env", lambda env: env)
    monkeypatch.setattr(bsc, "r2_last_modified", lambda env: built.get(env, datetime(2027, 1, 1)))
    assert bsc.needs_rebuild() is rebuild


def test_the_quarterly_crawl_leaves_russia_out_and_a_named_one_takes_it(monkeypatch, tmp_path):
    crawled = []
    monkeypatch.setattr(bsc, "sampling_boxes", lambda: {k: {"lat": (0, 1), "lon": (0, 1)}
                                                        for k in (*bsc.REGIONS, *bsc.MACROS)})
    monkeypatch.setattr(bsc, "_facet_month", lambda *a: ({m: 0 for m in range(1, 13)}, 0))
    monkeypatch.setattr(bsc.time, "sleep", lambda s: None)
    monkeypatch.setattr(bsc, "build_zone_curves_for_macro",
                        lambda macro, *a: crawled.append(macro["regions"][-1]) or {})
    monkeypatch.setattr(bsc, "load_dotenv", lambda path: None)
    for argv in ([], ["--zones", "RU"]):
        monkeypatch.setattr("sys.argv", ["x", "--local-only", "--out-dir", str(tmp_path), *argv])
        bsc.main()
    assert crawled == ["SE", "USW", "ANZ", "RU"]
