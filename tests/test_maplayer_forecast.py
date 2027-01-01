import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
from maplayer_forecast import interp_props


def test_interp_props_keeps_peak_and_omits_zeros():
    # mushroom 6.0 today -> 4.0 d6; morel 0 today -> 5.0 d6; chant low but moves
    today = {"mushroom": 6.0, "morel": 0.0, "chant": 3.0}
    d6 = {"mushroom": 4.0, "morel": 5.0, "chant": 3.2}
    props = interp_props(today, d6, threshold=4.5)
    assert props == {
        "mushroom_score": 6.0,
        "mushroom_score_d6": 4.0,
        "morel_score_d6": 5.0,   # morel d0 is 0 -> omitted; rises to 5 -> emitted
        "chant_score": 3.0,
        "chant_score_d6": 3.2,
    }


def test_interp_props_omits_d6_when_flat():
    # flat species: only d0 emitted; missing _d6 means "flat" client-side
    assert interp_props({"mushroom": 6.0}, {"mushroom": 6.0}) == {"mushroom_score": 6.0}


def test_interp_props_emits_zero_d6_for_real_decline():
    # genuine drop to 0 must be stored (0 != d0) so the client shows the decline
    assert interp_props({"mushroom": 6.0}, {"mushroom": 0.0}) == {
        "mushroom_score": 6.0,
        "mushroom_score_d6": 0.0,
    }


def test_interp_props_drops_triangle_below_threshold():
    # nothing reaches 4.5 on either endpoint -> drop
    assert interp_props({"mushroom": 3.0, "chant": 4.4}, {"mushroom": 4.0, "chant": 4.4}, threshold=4.5) == {}


def test_interp_props_keeps_species_order():
    # dict == ignores order; the GeoJSON bytes don't, so compare the key sequence.
    names = [f"sp{i}" for i in range(30)]
    today = {s: 6.0 for s in names}
    d6 = {s: 7.0 for s in names}
    assert list(interp_props(today, d6)) == [k for s in names for k in (f"{s}_score", f"{s}_score_d6")]


import numpy as np
from scipy.spatial import cKDTree
from maplayer_forecast import _combine_topk, last_day, score_pieces


def _one_by_one(xy_m, centres, cover, habitats, values):
    """score_pieces as a plain loop: one piece, day and species at a time."""
    tree = cKDTree(xy_m)
    out = np.full((values.shape[1], len(centres), len(habitats)), np.nan)
    for p, centre in enumerate(centres):
        r = 4000.0
        near = tree.query_ball_point(centre, r)
        while len(near) < 2 and r < 30000.0:
            r *= 1.6
            near = tree.query_ball_point(centre, r)
        if not near:
            continue
        near = np.asarray(near)
        weights = np.exp(-(np.linalg.norm(xy_m[near] - centre, axis=1) ** 2) / (2.0 * 10000.0 ** 2))
        for d in range(values.shape[1]):
            for s, codes in enumerate(habitats):
                if cover[p] in codes:
                    out[d, p, s] = _combine_topk(values[near, d, s], weights)
    return out


def test_score_pieces_equals_one_piece_at_a_time():
    # Dense places (over 20 near a piece: the median rule), sparse ones (a wider circle), none at all,
    # and scores missing for some places, days and whole species.
    rng = np.random.default_rng(1)
    xy_m = np.vstack([rng.uniform(0, 12_000, (150, 2)), rng.uniform(60_000, 160_000, (60, 2))])
    centres = np.vstack([rng.uniform(0, 12_000, (60, 2)), rng.uniform(60_000, 160_000, (60, 2)), [[900_000.0, 900_000.0]]])
    cover = rng.choice([311, 312, 999], len(centres))
    habitats = [{311}, {311, 312}, {312}, {313}]
    values = rng.uniform(0, 10, (len(xy_m), 3, 4)).round(2)
    values[rng.random(values.shape) < 0.05] = np.nan
    values[:, :, 0] = np.nan_to_num(values[:, :, 0], nan=5.0)      # one with no gaps: the shared median
    values[:, 1, 1] = np.nan
    want = _one_by_one(xy_m, centres, cover, habitats, values)
    got = score_pieces(cKDTree(xy_m), xy_m, centres, cover, habitats, values, chunk=7)
    np.testing.assert_allclose(got, want, rtol=1e-12)
    assert np.isfinite(want[0, :, 1]).sum() > 50 and np.isnan(want[1, :, 1]).all() and np.isnan(want[:, -1]).all()


def test_score_pieces_without_pieces():
    out = score_pieces(cKDTree([[0.0, 0.0]]), np.zeros((1, 2)), np.zeros((0, 2)), np.array([]), [{311}], np.zeros((1, 3, 1)))
    assert out.shape == (3, 0, 1)


def test_last_day_moves_today_by_the_forecast():
    nan = np.nan
    today = np.array([6.0, 9.0, 1.0, 5.0, 5.0])
    # up by 1; capped at 10; never below 0; no last day and no forecast at all: today's, not 0
    got = last_day(today, np.array([4.0, 2.0, 5.0, 3.0, nan]), np.array([5.0, 8.0, 0.0, nan, nan]))
    assert got.tolist() == [7.0, 10.0, 0.0, 5.0, 5.0]
