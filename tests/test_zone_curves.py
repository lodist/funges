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


def _curve(finds, fungi):
    return bsc.build_curve(dict(zip(range(1, 13), finds)), dict(zip(range(1, 13), fungi)), 0.6, 1.0, 200)[0]


def test_a_month_with_a_handful_of_finds_stays_closed():
    # The giant puffball in the US subarctic zone: one January find among few fungi was 11% of October, full season.
    curve = _curve([1, 1, 2, 4, 6, 7, 10, 33, 111, 74, 2, 1],
                   [1300, 1557, 2210, 4404, 6808, 5952, 7555, 12235, 18287, 10417, 3373, 1346])
    assert [m for m, r in curve["ratio"].items() if r == 0] == [1, 2, 3, 4, 11, 12]
    assert curve["multiplier"][1] == 0.6 and curve["ratio"][10] == 1.0
    assert curve["ratio"][7] == pytest.approx(0.186, abs=0.001)      # ten finds are a month of its season


def test_one_odd_winter_does_not_open_a_common_species_season():
    # The matsutake in northern Scandinavia: 19 reports of January 2023, no other winter's, were 14% of August.
    curve = _curve([19, 0, 0, 0, 10, 1, 2, 1524, 1762, 75, 2, 0],
                   [26001, 31436, 55283, 65849, 102901, 127527, 158100, 300189, 426178, 253338, 79143, 25609])
    assert [m for m, r in curve["ratio"].items() if r > 0] == [8, 9, 10]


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
    monkeypatch.setattr(bsc, "crawl_cells", lambda macro_code, *a: crawled.append(macro_code) or [])
    monkeypatch.setattr(bsc, "load_dotenv", lambda path: None)
    for argv in ([], ["--zones", "RU"]):
        monkeypatch.setattr("sys.argv", ["x", "--local-only", "--out-dir", str(tmp_path), *argv])
        bsc.main()
    assert crawled == ["EU", "US", "ANZ", "RU"]


@pytest.fixture
def gbif(monkeypatch, tmp_path):
    """Two land cells and one species; `gbif.asked` lists the questions, `gbif.refuse` the cells GBIF won't answer."""
    state = SimpleNamespace(asked=[], refuse=set(), clock=0.0)

    def answer(keys, box, years):
        state.asked.append((box["lon"][0], keys[0]))
        state.clock += 60
        if box["lon"][0] in state.refuse:
            raise OSError("429")
        return {m: 300 for m in range(1, 13)}, 3600

    monkeypatch.setattr(bsc, "_facet_month", answer)
    monkeypatch.setattr(bsc, "TAXON_MAP", {"mushroom": [7]})
    monkeypatch.setattr(bsc, "PROGRESS_DIR", tmp_path / "progress")
    monkeypatch.setattr(bsc, "load_static_coords", lambda env: (
        np.array([1.0, 1.0]), np.array([1.0, 3.0]), np.array(["alpine", "temperate"])))
    monkeypatch.setattr(bsc.time, "monotonic", lambda: state.clock)
    monkeypatch.setattr(bsc.time, "sleep", lambda s: None)
    return state


BOX = {"lat": (0.0, 2.0), "lon": (0.0, 4.0)}


def test_the_crawl_goes_on_the_next_night_where_it_stopped(gbif):
    assert bsc.crawl_cells("US", BOX, "2021,2027", 2.0, deadline=90) is None   # the first cell takes 120 s
    assert [lon for lon, _ in gbif.asked] == [0.0, 0.0]
    with open(next(bsc.PROGRESS_DIR.iterdir()), "a", encoding="utf-8") as f:
        f.write('[[0.0, 2.0, 2.0, 4.0], {"1": 3')                              # cut off while writing
    cells = bsc.crawl_cells("US", BOX, "2021,2027", 2.0)
    assert [lon for lon, _ in gbif.asked] == [0.0, 0.0, 2.0, 2.0]              # only what was missing
    year = {m: 300 for m in range(1, 13)}
    assert cells == [("alpine", {"mushroom": year}, year), ("temperate", {"mushroom": year}, year)]
    assert bsc.crawl_cells("US", BOX, "2021,2027", 2.0) == cells and len(gbif.asked) == 4


def test_a_refused_cell_publishes_nothing_and_does_not_stop_the_scoring(gbif, monkeypatch):
    saved = []
    monkeypatch.setattr(bsc, "save_curves", lambda curves, dest: saved.append(dest))
    monkeypatch.setattr(bsc, "sampling_boxes", lambda: dict.fromkeys((*bsc.REGIONS, *bsc.MACROS), BOX))
    monkeypatch.setattr(bsc, "needs_rebuild", lambda: True)
    monkeypatch.setattr(bsc, "load_dotenv", lambda path: None)
    monkeypatch.setattr(bsc, "get_required_env", lambda env: env)
    monkeypatch.setattr("sys.argv", ["x"])
    gbif.refuse = {2.0}
    assert bsc.main() is False and saved == []
    gbif.refuse = set()
    assert bsc.main() is False                                                 # the priors wait for the next night
    assert len(saved) == len(bsc.QUARTERLY) + len(bsc.REGIONS)
    assert saved[-1] == "EU_ZONE_SEASON_CURVES"                                # a broken upload is not taken for a new one
    assert not list(bsc.PROGRESS_DIR.iterdir())
