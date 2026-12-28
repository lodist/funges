"""Range priors: GBIF tile decoding, the share maths, and the scoring lookup."""
import numpy as np
import pandas as pd

import build_range_priors as brp
import forecast_pipeline as fp
from range_prior import load_range_priors, range_prior_for_species


def _varint(n):
    out = bytearray()
    while True:
        out.append((n & 0x7F) | (0x80 if n > 0x7F else 0))
        n >>= 7
        if not n:
            return bytes(out)


def _field(num, payload):
    return _varint(num << 3 | 2) + _varint(len(payload)) + payload


def _zz(n):
    return (n << 1) ^ (n >> 63)


def test_decodes_multipoint_features_with_their_total():
    feature = (_field(2, _varint(0) + _varint(0))  # tags: total = values[0]
               + _field(4, b"".join(_varint(v) for v in (2 << 3 | 1, _zz(10), _zz(20), _zz(5), _zz(-3)))))
    value = _varint(5 << 3) + _varint(7)  # uint_value = 7
    layer = (_field(1, b"occurrence") + _field(2, feature) + _field(3, b"total")
             + _field(4, value) + _varint(5 << 3) + _varint(512))
    assert list(brp.decode_points(_field(3, layer))) == [(10, 20, 7, 512), (15, 17, 7, 512)]


def test_only_thorough_looking_without_finding_rules_a_species_out():
    background = np.array([5000.0, 50000.0, 0.0, 50.0, 5000.0])
    # core, well observed and absent, unobserved, barely observed, present but 10x rarer
    target = np.array([50.0, 0.0, 0.0, 0.0, 5.0])
    core, absent, unobserved, barely, rare = brp.possibility(target, background)
    assert core > 0.99
    assert absent < 0.1
    assert unobserved == 1.0  # no observations is not evidence of absence
    assert barely > 0.9  # 50 records would not have turned up a 1-in-100 species
    assert rare > 0.9  # "can it grow here", not "how often is it seen"


def test_a_species_must_be_possible_at_every_scale():
    # Locally too few records to tell; regionally thoroughly observed without it.
    local = (np.array([0.0, 20.0]), np.array([50.0, 1000.0]))
    regional = (np.array([0.0, 20.0]), np.array([50000.0, 1000.0]))
    prior = brp.range_prior([local[0], regional[0]], [local[1], regional[1]])
    assert brp.possibility(*local)[0] > 0.9
    assert prior[0] < 0.01


def test_a_wider_scale_rules_out_what_thin_recording_left_open():
    # Russia's east: too little looking at 50 and 150 km to tell; 700 km holds plenty and none of it.
    targets = [np.array([0.0, 20.0])] * 3
    backgrounds = [np.array([50.0, 1000.0]), np.array([400.0, 1000.0]), np.array([60000.0, 1000.0])]
    assert brp.range_prior(targets[:2], backgrounds[:2])[0] > 0.5
    assert brp.range_prior(targets, backgrounds)[0] < 0.01


def test_a_macro_with_a_wider_scale_carries_it_in_its_stamp():
    two = {"lat": (40.0, 41.0), "lon": (10.0, 11.0)}
    three = dict(two, scales_km=(50.0, 150.0, 700.0))
    priors, taxa = {"amaranth": np.ones(brp.grid_shape(two))}, {"amaranth": [6109534]}
    local = {"amaranth": np.zeros(brp.grid_shape(two), np.uint8)}
    assert brp.built_from_other_inputs(brp.to_npz(two, priors, taxa, local), taxa, three)  # built before the 700 km test
    assert not brp.built_from_other_inputs(brp.to_npz(three, priors, taxa, local), taxa, three)


def test_regional_absence_does_not_overrule_records_nearby():
    # A mountain population (3 records) inside lowlands that never have it.
    local = (np.array([3.0, 20.0]), np.array([1000.0, 1000.0]))
    regional = (np.array([3.0, 20.0]), np.array([100000.0, 1000.0]))
    assert brp.possibility(*regional)[0] < 0.01
    assert brp.range_prior([local[0], regional[0]], [local[1], regional[1]])[0] > 0.9


def test_a_country_judges_its_own_find_areas_by_its_own_share():
    # Left of column 3 the species is logged a hundred times less than on the right, whose
    # share is the whole area's. Column 0: a real population there. Column 2: nobody found it.
    target = np.array([[12.0, 30.0, 0.0, 230.0, 230.0]])
    background = np.array([[75000.0, 12000.0, 25000.0, 15000.0, 15000.0]])
    raw = target
    own = brp.own_share_possibility(raw, target, background, 3)
    before = brp.range_prior([target, target], [background, background])[0]
    after = brp.range_prior([target, target], [background, background], own)[0]
    assert before[0] < 0.1 and after[0] > 0.9
    assert before[2] < 0.01 and after[2] == before[2]  # no records: the whole area's bar stays
    assert (after >= before).all()


def test_a_country_with_a_handful_of_records_has_no_share_of_its_own():
    target = np.array([[2.0, 0.0, 230.0, 230.0]])
    background = np.array([[75000.0, 25000.0, 15000.0, 15000.0]])
    own = brp.own_share_possibility(target, target, background, 2)
    assert (own[:, :2] == 0).all()
    assert own[0, 2] > 0.9


def test_only_finds_are_counted(monkeypatch):
    # Surveys also publish what they looked for and did not find.
    urls = []
    monkeypatch.setattr(brp, "_get", lambda url: urls.append(url) or b"")
    brp.count_grid({"lat": (40.0, 50.0), "lon": (0.0, 10.0)}, 2875979, "1990,2025")
    assert urls and all("occurrenceStatus=PRESENT" in url for url in urls)


def test_smoothing_keeps_record_counts():
    macro = {"lat": (40.0, 50.0), "lon": (0.0, 20.0)}
    grid = np.zeros(brp.grid_shape(macro))
    grid[50, 100] = 10.0
    smoothed = brp.smooth_counts(grid, brp.lat_centers(macro))
    # Kernel-weighted counts: the peak equals the records at the centre, not their average.
    assert abs(smoothed[50, 100] - 10.0) < 0.5


def test_published_grid_round_trips_into_scoring():
    macro = {"lat": (40.0, 41.0), "lon": (10.0, 11.0)}
    grid = np.ones(brp.grid_shape(macro))
    grid[:, :5] = 0.0  # western half: well observed, species absent
    raw = brp.to_npz(macro, {"amaranth": grid}, {"amaranth": [6109534]},
                     {"amaranth": np.ones(brp.grid_shape(macro), np.uint8)})
    priors = load_range_priors(raw)
    assert not brp.built_from_other_inputs(raw, {"amaranth": [6109534]})
    assert brp.built_from_other_inputs(raw, {"amaranth": [6109534], "sorrel": [2888951]})  # species added
    assert brp.built_from_other_inputs(raw, {"amaranth": [6109534, 1]})  # key added
    rows = pd.DataFrame({"Latitude": [40.5, 40.5, 60.0, np.nan],
                         "Longitude": [10.2, 10.8, 10.5, 10.5]})
    got = range_prior_for_species(rows, {"range_prior": priors["amaranth"]})
    assert got.tolist() == [0.0, 1.0, 1.0, 1.0]  # outside the grid / no coordinate -> no evidence
    assert range_prior_for_species(rows, {}) == 1.0


def test_a_mushroom_away_from_its_records_takes_the_factor_for_its_ground():
    macro = {"lat": (60.0, 61.0), "lon": (10.0, 12.0)}
    target, background = np.zeros(brp.grid_shape(macro)), np.zeros(brp.grid_shape(macro))
    target[5, 10] = 1.0  # one record of it at 60.55 N, 11.05 E
    background[1, 5] = 1000.0  # 1000 fungi records at 60.15 N, 10.55 E: 10 of it at a 1% share
    local = brp.local_evidence(target, background, 0.01, brp.lat_centers(macro))
    assert local[4:7, 8:13].min() == 2 and (local == 2).sum() == 15  # ±1 cell north-south, ±2 east-west at 60 N
    assert local[1, 5] == 1 and local[9, 0] == 0
    raw = brp.to_npz(macro, {"sp": np.ones(target.shape)}, {"sp": [1]}, {"sp": local})
    prior = load_range_priors(raw)["sp"]
    rows = pd.DataFrame({"Latitude": [60.55, 60.15, 60.95, 70.0], "Longitude": [11.05, 10.55, 10.05, 11.0]})
    got = range_prior_for_species(rows, {"range_prior": prior, "local_records": [0.8, 0.5]})
    assert got.tolist() == [1.0, 0.5, 0.8, 1.0]  # near its record, looked and none, too few records, off the grid
    assert range_prior_for_species(rows, {"range_prior": prior}).tolist() == [1.0] * 4  # no factor fitted
    stale = {"range_prior": {**prior, "local": None}, "local_records": [0.8, 0.5]}  # priors built before the grid
    assert range_prior_for_species(rows, stale).tolist() == [1.0] * 4


def test_score_is_scaled_by_the_prior():
    from _phase2_fixture import species_params

    params = species_params()["sp_curve"]
    rows = pd.DataFrame({
        "Latitude": [40.5, 40.5], "Longitude": [10.2, 10.8],
        "Temperature (C)": [11.0, 11.0], "Humidity (%)": [80.0, 80.0],
        "TotalPrecipitation_mm": [5.0, 5.0], "Wind Speed (m/s)": [1.0, 1.0],
        "Elevation (m)": [1200.0, 1200.0], "ph_level": [6.5, 6.5],
        "dist_m_water": [100.0, 100.0], "dist_m_sea": [100.0, 100.0],
        "climate_zone": ["temperate", "temperate"], "Date": pd.to_datetime(["2026-06-13"] * 2),
    })
    grid = np.full((10, 10), 255, dtype=np.uint8)
    grid[:, :5] = 0
    with_prior = dict(params, range_prior={"lat0": 40.0, "lon0": 10.0, "step": 0.1, "grid": grid})
    scored = fp.calculate_mushroom_score(rows.copy(), {"sp": with_prior}, {})
    plain = fp.calculate_mushroom_score(rows.copy(), {"sp": params}, {})
    assert scored["sp_score"].iloc[0] == 0.0
    assert scored["sp_score"].iloc[1] == plain["sp_score"].iloc[1] > 0


def test_host_prior_sums_a_species_hosts_and_saturates():
    from range_prior import COVER_SCALE, HOST_FULL_COVER, host_prior

    share = lambda v: np.full((1, 3), round(v * COVER_SCALE), dtype=np.uint16)  # noqa: E731
    cover = {"lat0": 0.0, "lon0": 0.0, "step": 0.05, "mapped": np.array([[True, True, False]]),
             "classes": {"spruce_fir": share(0.0), "aspen_birch": share(HOST_FULL_COVER / 4),
                         "oak_hickory": share(0.9)}}
    assert host_prior(cover, ["spruce_fir"])["grid"][0, :2].max() == 0  # no host trees: cannot fruit
    assert host_prior(cover, ["spruce_fir"])["grid"][0, 2] == 255  # off the map: no evidence
    half = host_prior(cover, ["aspen_birch", "aspen_birch"])["grid"][0, 0] / 255  # listed twice, summed
    assert abs(half - 0.5) < 0.05
    assert host_prior(cover, ["oak_hickory"])["grid"].min() == 255


def test_host_pixels_land_in_their_cells():
    import build_host_cover as bhc
    from affine import Affine
    from pyproj import Transformer

    macro = {"lat": (40.0, 41.0), "lon": (10.0, 11.0)}
    shape = bhc.grid_shape(macro)
    counts, total = {"picea": np.zeros(shape)}, np.zeros(shape)
    arr = np.array([[1, 7], [255, 1]], dtype=np.uint8)  # picea, no trees / nodata, picea
    transform = Affine(0.05, 0, 10.0, 0, -0.05, 40.1)  # pixels are exactly the grid's top-left cells
    identity = Transformer.from_crs("EPSG:4326", "EPSG:4326", always_xy=True)
    bhc.bin_pixels(counts, total, macro, identity, transform, arr, 255, {"picea": 1})
    assert total.sum() == 3  # nodata is not ground
    assert counts["picea"][1, 0] == 1 and counts["picea"][0, 1] == 1 and counts["picea"].sum() == 2


def test_russian_oak_is_stone_birch_where_no_oak_grows():
    import build_host_cover as bhc

    oak = {"Moscow": (37.6, 55.75), "Perm": (56.2, 58.0), "Vladivostok": (131.9, 43.1),
           "Khabarovsk": (135.1, 48.5), "South Sakhalin": (142.7, 46.9), "Kunashir": (145.9, 44.0)}
    birch = {"Kamchatka": (158.6, 53.0), "Magadan": (150.8, 59.6), "North Sakhalin": (142.8, 52.0),
             "Urup": (150.0, 46.0), "Yakutsk": (129.7, 62.0)}
    assert not any(bhc.no_oak(*p) for p in oak.values())
    assert all(bhc.no_oak(*p) for p in birch.values())


def test_estimated_trees_fill_only_the_ground_the_map_does_not_reach():
    import io

    import build_host_cover as bhc
    from range_prior import COVER_SCALE, host_prior, load_host_cover

    macro = {"lat": (40.0, 40.05), "lon": (26.9, 27.1)}   # four cells, the map ends after the second
    total = np.array([[5.0, 5.0, 0.0, 0.0]])
    cover = {"fagus": np.array([[0.5, 0.0, 0.0, 0.0]]), "pinus": np.zeros((1, 4))}
    raw = io.BytesIO()
    np.savez(raw, classes=np.array(["pinus", "fagus"]), estimated=np.array([[True, True, True, False]]),
             cover=np.stack([np.full((1, 4), COVER_SCALE // 4), np.zeros((1, 4))]).astype(np.uint16))
    out = load_host_cover(bhc.to_npz(macro, cover, total, raw.getvalue()))
    assert out["mapped"].tolist() == [[True, True, True, False]]
    assert out["classes"]["pinus"][0].tolist() == [0, 0, COVER_SCALE // 4, 0]   # mapped cells keep their own
    assert host_prior(out, ["fagus"])["grid"][0].tolist() == [255, 0, 0, 255]   # no estimate: still unknown


def test_a_new_method_rebuilds_the_published_priors(monkeypatch):
    macro = {"lat": (40.0, 41.0), "lon": (10.0, 11.0)}
    ones = np.ones(brp.grid_shape(macro))
    raw = brp.to_npz(macro, {"amaranth": ones}, {"amaranth": [6109534]}, {"amaranth": ones.astype(np.uint8)})
    assert not brp.built_from_other_inputs(raw, {"amaranth": [6109534]})
    monkeypatch.setattr(brp, "METHOD", brp.METHOD + "-next")
    assert brp.built_from_other_inputs(raw, {"amaranth": [6109534]})


def test_casual_records_prove_presence_but_never_absence():
    # core; Finnish-dandelion-like (a normal share of casual records); Scottish-amaranth-
    # like (half a record amid much looking); unrecorded; barely observed
    target = np.array([64.0, 16.0, 0.5, 0.0, 0.0])
    background = np.array([10000.0, 10000.0, 40000.0, 40000.0, 50.0])
    core, finland, scotland, unrecorded, unobserved = brp.casual_presence(target, background)
    assert finland > 0.95
    assert scotland < 0.01
    assert unrecorded == 0.0 and unobserved == 0.0  # no records is no proof, however little the looking


def test_ph_gate_drops_acid_ground_and_keeps_no_evidence():
    df = pd.DataFrame({"ph_level": [5.0, 5.5, 5.85, 6.2, 7.8, np.nan]})
    out = range_prior_for_species(df, {"pH_gate": [5.5, 6.2]})
    np.testing.assert_allclose(out, [0.0, 0.0, 0.5, 1.0, 1.0, 1.0])
    assert range_prior_for_species(df, {}) == 1.0


def test_climate_gate_cuts_hot_dry_ground_and_keeps_no_evidence():
    # Two cells of a 0.25 deg grid: a cool wet one and a hot dry one; months 1-12.
    tmean = np.full((12, 2, 2), 10.0)
    tmean[5:8, 0, 1] = 21.0                     # summer 21 °C in the second cell
    rain = np.full((12, 2, 2), 3.0)
    rain[8:11, 0, 1] = 1.0                      # dry autumn there
    grid = {"lat": np.array([50.0, 49.75]), "lon": np.array([0.0, 0.25]), "tmean": tmean, "rain": rain}
    df = pd.DataFrame({"Latitude": [50.0, 50.0, 10.0], "Longitude": [0.0, 0.25, 0.0]})
    gate = {"summer_tmean": [20.7, 18.7], "autumn_rain": [1.03, 1.71]}
    out = range_prior_for_species(df, {"climate_gate": gate, "era5_normals": grid})
    np.testing.assert_allclose(out, [1.0, 0.0, 1.0])   # cool and wet, hot and dry, off the grid
    half = dict(grid, tmean=np.where(tmean == 21.0, 19.7, tmean))
    np.testing.assert_allclose(range_prior_for_species(df, {"climate_gate": {"summer_tmean": [20.7, 18.7]},
                                                            "era5_normals": half})[1], 0.5)
    assert range_prior_for_species(df, {"climate_gate": gate}) == 1.0  # no grid: open


def test_climate_gate_cuts_frosty_ground():
    tmean = np.full((12, 2, 2), 15.0)
    tmean[[11, 0, 1]] = [[8.0, 1.0], [5.0, 8.0]]   # December-February
    grid = {"lat": np.array([50.0, 49.75]), "lon": np.array([0.0, 0.25]), "tmean": tmean,
            "rain": np.full((12, 2, 2), 3.0)}
    df = pd.DataFrame({"Latitude": [50.0, 50.0, 49.75], "Longitude": [0.0, 0.25, 0.0]})
    out = range_prior_for_species(df, {"climate_gate": {"winter_tmean": [3.0, 7.0]}, "era5_normals": grid})
    np.testing.assert_allclose(out, [1.0, 0.0, 0.5])


def test_a_warm_valley_keeps_its_summer_in_a_cold_cell():
    # One cell around 2,000 m: a valley town at 600 m, a pasture at 2,000 m, and a place whose altitude is unknown.
    tmean = np.full((12, 1, 1), 9.0)
    grid = {"lat": np.array([47.0, 46.75]), "lon": np.array([9.5, 9.75]), "tmean": tmean, "rain": np.full((12, 1, 1), 3.0)}
    grid = {**grid, **{name: np.tile(grid[name], (1, 2, 2)) for name in ("tmean", "rain")}}
    normals = {"lat": np.array([46.9, 46.9, 47.4, 47.4]), "lon": np.array([9.4, 10.0, 9.4, 10.0]),
               "elev": np.full(4, 2000.0), "t2m": np.tile(np.where(np.isin(np.arange(12), [5, 6, 7]), 9.0, 0.0), (4, 1))}
    df = pd.DataFrame({"Latitude": [46.9] * 3, "Longitude": [9.5] * 3, "Elevation (m)": [600.0, 2000.0, np.nan]})
    params = {"climate_gate": {"local_summer_tmean": [14.0, 17.0]}, "era5_normals": grid, "local_normals": normals}
    np.testing.assert_allclose(range_prior_for_species(df, params), [1.0, 0.0, 0.0])
    del params["local_normals"]
    np.testing.assert_allclose(range_prior_for_species(df, params), [1.0, 1.0, 1.0])  # file not loaded: open


def test_climate_gate_reads_the_southern_summer(monkeypatch):
    import era5_normals
    from range_prior import attach_climate

    tmean = np.full((12, 2, 2), 10.0)
    tmean[[11, 0, 1]] = 21.0                    # hot December-February: summer in the south, winter in the north
    grid = {"lat": np.array([-40.0, -40.25]), "lon": np.array([170.0, 170.25]), "tmean": tmean,
            "rain": np.full((12, 2, 2), 3.0)}
    monkeypatch.setattr(era5_normals, "load", lambda region: grid)
    df = pd.DataFrame({"Latitude": [-40.0], "Longitude": [170.0]})
    for region, expected in (("ANZ", 0.0), ("NE", 1.0)):
        params = {"lc": {"climate_gate": {"summer_tmean": [20.7, 18.7]}}}
        attach_climate(params, region)
        np.testing.assert_allclose(range_prior_for_species(df, params["lc"]), [expected])
