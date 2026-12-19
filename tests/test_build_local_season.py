"""Local season curves: each place's season from the records around it, not its region's."""
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend" / "tools"))
import build_local_season as ls  # noqa: E402

LATS = 40.0 + (np.arange(60) + 0.5) * 0.1  # a 6° square of 0.1° cells


def _grids():
    """Even looking everywhere; the species is found in October in the south, July in the north."""
    fungi = np.full((12, 60, 60), 100.0, np.float32)
    species = np.zeros_like(fungi)
    species[9, :30] = 5.0
    species[6, 30:] = 5.0
    return species, fungi


def test_each_half_gets_its_own_peak_month():
    species, fungi = _grids()
    ratio = ls.season_ratio(species, fungi, LATS, ("wide", 50.0, 10.0, None), None, {"fungi": {}, "own": {}})
    assert np.argmax(ratio[:, 5, 30]) == 9 and ratio[6, 5, 30] < 0.2      # the south: October
    assert np.argmax(ratio[:, 55, 30]) == 6 and ratio[9, 55, 30] < 0.2    # the north: July


def test_one_curve_for_the_whole_square_cannot_tell_them_apart():
    species, fungi = _grids()
    pooled = ls.to_ratio(ls.month_shares(species.sum(axis=(1, 2)), fungi.sum(axis=(1, 2))))
    assert pooled[6] == pooled[9] == 1.0


def test_a_place_without_records_borrows_from_its_climate_analogues():
    # Two climates in alternating stripes; records only in the outer stripes. The middle stripes
    # are far from any record of their own climate but share it with the outer ones.
    fungi = np.full((12, 20, 40), 100.0, np.float32)
    species = np.zeros_like(fungi)
    warm, cold = (15.5, 30.5, 3.5), (5.5, 10.5, 12.5)
    coords = np.empty((3, 20, 40))
    for c, climate in ((slice(0, 10), warm), (slice(10, 20), cold), (slice(20, 30), warm), (slice(30, 40), cold)):
        coords[:, :, c] = np.array(climate)[:, None, None]
    species[9, :, 0:10] = 5.0     # the warm climate's October
    species[6, :, 30:40] = 5.0    # the cold climate's July
    ratio = ls.season_ratio(species, fungi, LATS[:20], ("climate only", None, 10.0, 1.0), coords,
                            {"fungi": {}, "own": {}})
    assert np.argmax(ratio[:, 10, 25]) == 9     # a warm stripe with no records: October
    assert np.argmax(ratio[:, 10, 15]) == 6     # a cold one: July


def test_the_joint_kernel_keeps_slopes_and_valleys_apart():
    # 10 km stripes: valleys (22 °C summers) fruit in October, slopes (12 °C) in July.
    fungi = np.full((12, 20, 40), 100.0, np.float32)
    species = np.zeros_like(fungi)
    coords = np.empty((3, 20, 40))
    for start in range(0, 40, 2):
        valley = start % 4 == 0
        coords[:, :, start:start + 2] = np.array([(27.0 if valley else 17.0), 25.0, 5.0])[:, None, None]
        species[9 if valley else 6, :, start:start + 2] = 5.0
    caches = lambda: {"fungi": {}, "own": {}}  # noqa: E731
    joint = ls.season_ratio(species, fungi, LATS[:20], ("joint", 50.0, 10.0, 1.0), coords, caches())
    distance = ls.season_ratio(species, fungi, LATS[:20], ("wide", 50.0, 10.0, None), coords, caches())
    assert np.argmax(joint[:, 10, 20]) == 9 and joint[6, 10, 20] < 0.2     # a valley: October
    assert np.argmax(joint[:, 10, 22]) == 6 and joint[9, 10, 22] < 0.2     # a slope: July
    assert min(distance[6, 10, 20], distance[9, 10, 20]) > 0.8              # distance alone mixes them


def test_the_climate_layer_moves_without_steps():
    ramp = np.broadcast_to(np.arange(ls.CLIMATE_BINS[0], dtype=float)[:, None, None], ls.CLIMATE_BINS)
    f_bins = np.stack([ramp.ravel()] * 12)
    coords = np.array([[[10.5, 10.6, 10.9, 11.5]], [[5.5] * 4], [[5.5] * 4]])
    out = ls.climate_lookup(f_bins, coords, np.nan)[0, 0]
    assert np.allclose(out, [10.0, 10.1, 10.4, 11.0])


def test_a_seam_is_a_step_between_neighbours_of_one_climate():
    factor = np.zeros((12, 1, 3))
    factor[:, 0, 1:] = 0.5                       # a jump between the first and second cell
    coords = np.zeros((3, 1, 3))
    valid = np.ones((1, 3), bool)
    assert ls.steps(factor, valid, coords).max() == 0.5           # same climate: a seam
    coords[0, 0, 1:] = 4.0                                         # the second cell is 4 °C cooler
    assert ls.steps(factor, valid, coords).max() == 0.0            # a slope: the ground explains it
    assert ls.steps(factor, valid).max() == 0.5                    # all neighbours count it


def test_few_records_lean_on_the_prior_many_on_their_own():
    local, prior = np.array([0.0, 1.0]), np.array([1.0, 0.0])
    assert np.allclose(ls.shrink(local, 0.0, prior, 30.0), prior)
    assert np.allclose(ls.shrink(local, 3000.0, prior, 30.0), local, atol=0.01)
    assert np.allclose(ls.shrink(np.array([np.nan, np.nan]), 5.0, prior, 30.0), prior)


# Bay bolete and all fungi by month, GBIF human observations 2010-2026, 46.25-46.65 N 8.6-9.7 E (north
# of Bellinzona), and the same one band south (45.85-46.25 N), whose curve stands in for the climate's.
TICINO_BAY = np.array([0, 0, 0, 0, 0, 0, 1, 6, 9, 16, 1, 2], float)
TICINO_FUNGI = np.array([86, 101, 91, 188, 7191, 5552, 3947, 3450, 4290, 2185, 254, 72], float)
SOUTH = ls.month_shares(np.array([1, 0, 0, 0, 1, 2, 3, 26, 35, 62, 19, 0], float),
                        np.array([418, 336, 495, 809, 1940, 1081, 735, 1804, 2967, 5782, 1542, 196], float))


def _mixed(finds, fungi, prior, k=10.0):
    return ls.to_ratio(ls.shrink(ls.month_shares(finds, fungi), finds.sum(axis=0), prior, k))


def _layer(finds, fungi, prior, k=10.0, careful_k=ls.CAREFUL_K):
    return ls.to_ratio(ls.layer_shares(finds, fungi, prior, k, careful_k))


def test_two_finds_in_a_month_few_looked_in_do_not_make_it_the_peak():
    assert _mixed(TICINO_BAY, TICINO_FUNGI, SOUTH)[11] == 1.0            # what the mixing alone makes of them
    ratio = _layer(TICINO_BAY, TICINO_FUNGI, SOUTH)
    assert np.argmax(ratio) == 9 and ratio[11] < 0.25


def test_a_month_well_looked_in_keeps_its_own_rate():
    finds, fungi = TICINO_BAY.copy(), TICINO_FUNGI.copy()
    finds[11], fungi[11] = 60.0, 2160.0                                  # the same December rate, 30 times the looking
    assert np.argmax(_layer(finds, fungi, SOUTH)) == 11


def test_a_month_nobody_looked_in_is_not_opened_by_its_climate():
    # The far north's oysters: found in September, no looking under the snow, a climate that peaks then.
    finds, fungi, winter = np.zeros(12), np.full(12, 300.0), np.full(12, 0.02)
    finds[8], fungi[[11, 0, 1, 2]], winter[[11, 0]] = 12.0, 0.0, 0.4
    ratio = _layer(finds, fungi, winter)
    assert np.argmax(ratio) == 8 and ratio[0] < _mixed(finds, fungi, winter)[0] + 0.1


def test_with_the_same_looking_every_month_the_readings_differ_only_in_their_pull():
    rng = np.random.default_rng(0)
    finds, prior = rng.poisson(rng.uniform(0, 8, (12, 50))).astype(float), rng.dirichlet(np.ones(12), 50).T
    finds[:, 0] = 0.0                                                    # no finds: the prior's curve
    fungi = np.full_like(finds, 400.0)
    assert np.allclose(_layer(finds, fungi, prior, 10.0, 10.0), _mixed(finds, fungi, prior))


def test_a_climate_s_thin_month_does_not_become_its_peak_either():
    # High valleys: found in August and September, one find among the 40 fungi of their Decembers.
    fungi = np.full((12, 20, 40), 10.0)
    species = np.zeros_like(fungi)
    species[7:9, :, :20] = 0.05
    fungi[11, :, :20], species[11, 10, 10] = 0.1, 1.0
    coords = np.full((3, 20, 40), 5.5)
    coords[:, :, 20:] = np.array([25.5, 30.5, 5.5])[:, None, None]       # the rest: another climate, found in October
    species[9, :, 20:] = 0.5
    ratio = ls.season_ratio(species, fungi, LATS[:20], ("climate only", None, 10.0, 1.0), coords, {"fungi": {}, "own": {}})
    assert np.argmax(ratio[:, 10, 5]) in (7, 8) and ratio[11, 10, 5] < 0.5


def test_a_continent_is_not_added_to_grids_built_without_the_careful_reading():
    for variant in ls.VARIANTS:
        assert ls.parse_variant(ls.label(variant)) == variant
    with pytest.raises(ValueError, match="unknown variant"):
        ls.parse_variant("joint: 50 km, k 10, climate kernel x1")        # what the grids of Oct-Dec 2026 say


def test_the_season_factor_matches_the_app_s():
    # Peak: no tilt, gate open; a tenth of the peak: gate just fully open; 2%: closed.
    assert np.allclose(ls.season_factor([1.0, 0.1, 0.02]), [1.0, 0.46, 0.0])


def test_the_south_s_summer_is_december_to_february(monkeypatch):
    import era5_normals
    lat, lon = np.arange(-9.0, -50.0, -1.0), np.arange(113.0, 181.0, 1.0)
    t = np.full((12, len(lat), len(lon)), 15.0)
    t[[11, 0, 1]], t[[5, 6, 7]] = 25.0, 5.0
    rain = np.full_like(t, 0.5)
    rain[[11, 0, 1]] = 1.0
    monkeypatch.setattr(era5_normals, "load", lambda region: {"lat": lat, "lon": lon, "tmean": t, "rain": rain})
    summer, winter, wet = (np.nanmedian(c) for c in ls.climate_coords("ANZ"))
    assert np.isclose(ls.CLIMATE_LOW[0] + summer * ls.CLIMATE_STEP[0], 25.0)
    assert np.isclose(ls.CLIMATE_LOW[1] + winter * ls.CLIMATE_STEP[1], 5.0)
    assert np.isclose(ls.CLIMATE_LOW[2] + wet * ls.CLIMATE_STEP[2], 3.0 / 7.5)   # Dec-Feb's share of the rain


def test_australia_and_new_zealand_is_one_region():
    assert set(np.unique(ls.cell_regions("ANZ"))) == {"ANZ"}


def test_australia_and_new_zealand_divide_by_every_observation(monkeypatch, tmp_path):
    # Few fungi are recorded in their dry summer, so a fungi divider read the few finds as a season.
    asked = []
    monkeypatch.setattr(ls, "macro_species", lambda code: {})
    monkeypatch.setattr(ls, "cached_grids",
                        lambda cache, code, name, keys, years: asked.append((code, name, tuple(keys))) or np.zeros((12, 1, 1)))
    ls.crawl(tmp_path, ("ANZ", "EU"))
    assert set(asked) == {("ANZ", "all", ()), ("EU", "fungi", (ls.FUNGI,))}


def test_a_species_held_back_in_new_zealand_has_no_curve_there(monkeypatch):
    lats, lons = np.array([-40.0, -30.0]), np.array([150.0, 175.0])   # south to north
    monkeypatch.setattr(ls, "axes", lambda code: (lats, lons))
    monkeypatch.setattr(ls, "climate_coords", lambda code: None)
    monkeypatch.setattr(ls, "load_counts", lambda *a: np.zeros((12, 2, 2)))
    monkeypatch.setattr(ls, "season_ratio", lambda *a: np.full((12, 2, 2), 0.5))
    lat, lon, q = ls.export(None, "ANZ", None, ["morel", "native_hedgehog"], step=1)
    assert lat.tolist() == [-30.0, -40.0]                     # rows north to south
    assert (q[0] == 127).all()                                # morel: everywhere
    assert (q[1, :, 1, 1] == 255).all()                       # hedgehog: none at 40 S 175 E
    assert (q[1, :, :, 0] == 127).all() and (q[1, :, 0, 1] == 127).all()
