"""Scores of the map's land pieces from the places around them, and what the map stores of them.

A piece holds two scores per species, today's (d0) and the last forecast day's (d6); the app interpolates between
them. Used by maplayer.py.
"""
from __future__ import annotations
import numpy as np
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree

CLOSE = 7               # from this zoom on a land file's cells are smaller than the way between two places
REACH = 1.0             # cells: how wide the zoomed-out cells look for their mean
INTERP_THRESHOLD = 4.5  # keep a triangle only if some species peaks >= this on d0 or d6


def interp_props(today_scores, d6_scores, threshold: float = INTERP_THRESHOLD) -> dict:
    """Two-point forecast props for one triangle.

    today_scores = the *production* today score per species (so day 0 of the
    forecast matches the today tile exactly); d6_scores = last forecast day. The
    client interpolates d0->d6 per slider day, so only the two endpoints are stored.

    Returns {} (drop the triangle) unless some species' max(today, d6) >= threshold
    — this is the union keep-rule, identical for the today and forecast tiles, so a
    kept polygon is present in both and never pops in/out.

    Emits `{s}_score` (d0) when non-zero, and `{s}_score_d6` only when it *differs*
    from d0. A missing _d6 therefore means "flat": the client coalesces it back to
    d0, so a polygon we can't forecast holds its value instead of fading to 0.
    """
    # Ordered union, not a set: str hashing is randomised per process, so a set would
    # shuffle the property order run to run and no two GeoJSONs would compare equal.
    species = dict.fromkeys([*today_scores, *d6_scores])
    peak = max((max(today_scores.get(s, 0.0), d6_scores.get(s, 0.0)) for s in species), default=0.0)
    if peak < threshold:
        return {}
    props: dict = {}
    for s in species:
        v0 = round(float(today_scores.get(s, 0.0)), 1)
        v6 = round(float(d6_scores.get(s, 0.0)), 1)
        if v0 != 0:
            props[f"{s}_score"] = v0
        if v6 != v0:
            props[f"{s}_score_d6"] = v6
    return props


# tippecanoe for the pieces of a land file with zooms, with tile_zooms on each. The outlines are smoothed already,
# neighbours together: thinned one by one, gaps show between them. A few tiles pass the usual 500 kB; leaving pieces out
# of them would show as holes. The heaviest, southern Europe at zoom 6 in the middle of October, has 990 kB.
ZOOMED_TILES = ("-z8", "-d12", "-D10", "--no-line-simplification", "--maximum-tile-bytes=1500000")


def tile_zooms(zoom):
    """The zooms tippecanoe draws a piece at: its own, and the coarsest pieces at every zoom further out."""
    return {"minzoom": 0 if zoom == 3 else int(zoom), "maxzoom": int(zoom)}


def _combine_topk(values: np.ndarray, weights: np.ndarray) -> float:
    """One piece's score from the places near it: the median of the nearest 30% where at least 20 have a score,
    otherwise their mean, weighted by nearness."""
    m = np.isfinite(values)
    if not np.any(m):
        return np.nan
    v, w = values[m], weights[m]
    if v.size >= 20:
        k = max(5, int(0.3 * w.size))
        top = np.argpartition(-w, k - 1)[:k]
        return float(np.median(v[top]))
    s = w.sum()
    return float(np.dot(v, w) / s) if s > 0 else np.nan


def last_day(today, first, last):
    """The last forecast day's scores: today's as the scoring published them, moved by the forecast's change from its
    first to its last day, within 0 and 10. Without a forecast a piece holds today's, never 0."""
    moved = np.clip(today + (last - first), 0.0, 10.0)
    return np.where(np.isfinite(moved), moved, today)


def nearest_places(tree, centres, *, base_radius_km=4, max_radius_km=30, min_neighbors=2):
    """Each centre's places within base_radius_km, or within a wider circle, up to about max_radius_km, until it has
    min_neighbors."""
    r_m, r_max = base_radius_km * 1000.0, max_radius_km * 1000.0
    near = tree.query_ball_point(centres, r_m, return_sorted=False)
    while r_m < r_max:
        few = np.flatnonzero(np.fromiter(map(len, near), int, len(near)) < min_neighbors)
        if not len(few):
            break
        r_m *= 1.6
        near[few] = tree.query_ball_point(centres[few], r_m, return_sorted=False)
    return near


def score_pieces(tree, xy_m, centres, cover, habitats, values, *, sigma_m=10000.0, chunk=500):
    """Every piece's scores on every day: (days x pieces x species), NaN where the piece's land cover is not the
    species' or no place near it has a score.

    centres: the pieces' middles, in the metres of xy_m, the places' (`tree`). habitats: each species' land-cover
    codes. values: the places' own scores (places x days x species). Pieces with as many places near them and the same
    land cover are scored together."""
    out = np.full((values.shape[1], len(centres), len(habitats)), np.nan)
    if not len(centres):
        return out
    near = nearest_places(tree, centres)
    count = np.fromiter(map(len, near), int, len(near))
    for code in np.unique(cover):
        species = np.flatnonzero([code in codes for codes in habitats])
        if not len(species):
            continue
        for n in np.unique(count[(cover == code) & (count > 0)]):
            same = np.flatnonzero((cover == code) & (count == n))
            for part in np.split(same, range(chunk, len(same), chunk)):
                idx = np.array(near[part].tolist())
                dist = np.linalg.norm(xy_m[idx] - centres[part][:, None], axis=2)
                weights = np.exp(-(dist ** 2) / (2.0 * sigma_m ** 2))
                scores = _combine(values[idx][..., species], weights)
                out[np.ix_(range(len(out)), part, species)] = scores.swapaxes(0, 1)
    return out


def _where_it_grows(scores, cover, habitats):
    """Scores (pieces x days x species) as (days x pieces x species), NaN on land that is not the species'."""
    grows = np.column_stack([np.isin(cover, list(codes)) for codes in habitats])
    return np.where(grows[:, None], scores, np.nan).swapaxes(0, 1)


BEYOND = 0.3    # degrees: the land files reach about as far past the last places


def score_between(triangles, centres, cover, habitats, values, *, beyond=False):
    """score_pieces for small cells: the score runs in a straight line between the three places around a centre, so
    no big step shows where one triangle meets the next. triangles: scipy's Delaunay of the places, in the degrees of
    `centres`. A place without a score leaves it to the other two; a piece off the triangles has none, or with
    `beyond` that of the nearest places, up to three within BEYOND, by their nearness (on a coast, or towards the
    next region)."""
    inside = triangles.find_simplex(centres)
    to = triangles.transform[inside]
    near = np.einsum("nij,nj->ni", to[:, :2], centres - to[:, 2])
    weights = np.clip(np.column_stack((near, 1 - near.sum(axis=1))), 0, 1)
    places = triangles.simplices[inside]
    off = inside < 0
    if beyond and off.any():
        distance, near = cKDTree(triangles.points).query(centres[off], k=3, distance_upper_bound=BEYOND)
        places[off] = np.where(near < len(values), near, 0)
        weights[off] = np.where(near < len(values), 1 / (distance + 1e-6), 0)
    around = values[places]
    has = np.isfinite(around) & (beyond | ~off)[:, None, None, None]
    w = weights[:, :, None, None] * has
    total = w.sum(axis=1)
    with np.errstate(invalid="ignore", divide="ignore"):
        scores = np.where(total > 0, (np.where(has, around, 0.0) * w).sum(axis=1) / total, np.nan)
    return _where_it_grows(scores, cover, habitats)


def cell_size(zoom, wide=1):
    """The square cells of a land file with zooms, in degrees (`cell` in funges-lab's land_shapes.py). `wide`: how many
    times wider the region's are; those of zoom 3 are the same everywhere."""
    size = {7: 0.04, 8: 0.0375}.get(int(zoom)) or 0.05 * 2.0 ** (6 - int(zoom))
    return size * wide if zoom > 3 else size


def cell_middles(points, zoom, wide=1):
    """The middle of the cell each point lies in."""
    size = cell_size(zoom, wide)
    return (np.floor(points / size) + 0.5) * size


def score_around(tree, centres, cover, habitats, values, reach):
    """score_pieces for the big cells of a zoomed-out map: the mean of the places around a cell, the near ones counting
    most. A cell's own few places alone left good and poor cells side by side, a patchwork. tree: a cKDTree of the
    places, in the degrees of `centres`. reach: how fast a place counts less with its distance, in the same."""
    cells, which = np.unique(centres, axis=0, return_inverse=True)
    near = tree.query_ball_point(cells, 2.5 * reach)
    cell = np.repeat(np.arange(len(cells)), [len(n) for n in near])
    used, place = np.unique(np.concatenate([np.asarray(n, int) for n in near]), return_inverse=True)
    weights = np.exp(-((tree.data[used[place]] - cells[cell]) ** 2).sum(axis=1) / (2 * reach ** 2))
    weights = csr_matrix((weights, (cell, place)), shape=(len(cells), len(used)))
    days = values.shape[1:]
    around = values[used].reshape(len(used), np.prod(days))
    with np.errstate(invalid="ignore", divide="ignore"):
        scores = (weights @ np.nan_to_num(around)) / (weights @ np.isfinite(around).astype(float))
    return _where_it_grows(scores[which.ravel()].reshape(len(centres), *days), cover, habitats)


def _combine(values, weights):
    """_combine_topk of many pieces at once: values (pieces x places x days x species), weights (pieces x places)."""
    finite = np.isfinite(values)
    n = finite.sum(axis=1)
    w = weights[:, :, None, None] * finite
    total = w.sum(axis=1)
    with np.errstate(invalid="ignore", divide="ignore"):
        out = np.where(total > 0, (np.where(finite, values, 0.0) * w).sum(axis=1) / total, np.nan)
    places = weights.shape[1]
    if places >= 20:
        k = max(5, int(0.3 * places))
        top = np.argpartition(-weights, k - 1, axis=1)[:, :k]
        out = np.where(n == places, np.median(np.take_along_axis(values, top[:, :, None, None], axis=1), axis=1), out)
        for i, d, s in zip(*np.nonzero((n >= 20) & (n < places))):
            out[i, d, s] = _combine_topk(values[i, :, d, s], weights[i])
    return out
