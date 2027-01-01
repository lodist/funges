"""Cherry blossom peak-bloom forecast (roadmap #272 step 5).

A cherry peaks once winter is over and enough warmth has built up. Winter is the
count of days with a mean below CHILL_BELOW since 1 November. From the day it
reaches CHILL_DAYS (1 March in most of Europe and the US, later where winters are
warm), each day adds its mean above FORCE_BASE, and the peak is the day the sum
reaches the variety's FORCING. Where winter never gets there (south Florida) or the
sum is not reached by 30 June there is no peak, and nothing is drawn.

The trees are planted in towns and cities, so the cells are clipped to Natural
Earth's built-up areas (backend/generated/bloom_towns_*.geojson, from
backend/tools/build_bloom_towns.py): the layer shows where they are, not the land.

Fitted on NASA POWER temperatures, the source of the normals as well:
funges-lab/species/2026-09-30-cherry-blossom.md. The map follows Prunus serrulata
('Kanzan'); FORCING keeps the Yoshino requirement the DC fit gives as well.

Called at the end of each *_MapLayer.py through build_spectacles, which builds
every spectacle in season: this one, bluebell.py and superbloom.py, which share
the helpers below. Cherry blossom does nothing outside 1 February - 30 June.
"""
from __future__ import annotations

import inspect
import json
import shutil
import subprocess
import tempfile
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
import shapely

import r2
import score_history
from maplayer_forecast import CLOSE, ZOOMED_TILES, cell_size, tile_zooms

CHILL_BELOW = 17.0  # °C, daily mean
CHILL_DAYS = 120
FORCE_BASE = -3.0  # °C
FORCING = {"yoshino": 285.0, "kanzan": 485.0}  # °C·days above FORCE_BASE
MAP_VARIETY = "kanzan"
# Where the trees can be planted at all: a town is drawn only if a normal (1991-2020)
# year brings its bloom by this day. The latest place with planted Japanese cherries
# on iNaturalist, Umeå, comes on 2 June; Tromsø (14 June) and the ski towns have none.
LATEST_NORMAL_PEAK = (6, 7)  # month, day
# South of the equator the year turns half way: winter is counted from 1 May, the trees
# bloom from August and the latest normal peak that keeps a town is 7 December.
SOUTH = frozenset({"anz"})
LATEST_NORMAL_PEAK_SOUTH = (12, 7)
CELL = 0.1  # degrees; base points are averaged into cells this size
FINE = 5  # sub-cells per cell side the bands are smoothed on (0.02°)
PEAK_STEP = 0.25  # days: bands this far apart, so the colour ramp's steep part has no visible edges
GAP = 2  # cells: holes in a region's lattice up to twice this wide are filled from their neighbours
LAPSE = 0.0065  # °C per metre, moves a normal to a cell's elevation
EPOCH = date(1970, 1, 1)

_BACKEND = Path(__file__).resolve().parent
NORMALS_MACRO = {"ne": "EU", "se": "EU", "use": "US", "usw": "US", "anz": "ANZ"}
# Day of year at the middle of each month, where a monthly normal applies exactly.
_MID = np.array([15.5, 45.0, 74.5, 105.0, 135.5, 166.0, 196.5, 227.5, 258.0, 288.5, 319.0, 349.5])
_COLS = ["Date", "Latitude", "Longitude", "Elevation (m)", "Temperature (C) Max", "Temperature (C) Min"]
_RAIN_COLS = ["TotalPrecipitation_mm", "Rain Measured"]


def season(today):
    """First and last day of the season `today` falls in, or None outside 1 Feb - 30 Jun."""
    if not 2 <= today.month <= 6:
        return None
    return date(today.year - 1, 11, 1), date(today.year, 6, 30)


def season_south(today):
    """The southern season: 1 May - 31 December, or None outside 1 Aug - 31 Dec."""
    if not 8 <= today.month <= 12:
        return None
    return date(today.year, 5, 1), date(today.year, 12, 31)


def peak_index(tmean, forcing):
    """Index of the peak day in each row of `tmean` (points x days from 1 Nov), NaN if none.

    `tmean` must be complete: a NaN stops the sums from ever reaching the target.
    """
    chill = np.cumsum(tmean < CHILL_BELOW, axis=1)
    heat = np.cumsum(np.where(chill >= CHILL_DAYS, np.maximum(tmean - FORCE_BASE, 0.0), 0.0), axis=1)
    done = heat >= forcing
    idx = done.argmax(axis=1).astype(float)
    idx[~done.any(axis=1)] = np.nan
    return idx


def _unit(lat, lon):
    la, lo = np.radians(np.asarray(lat, float)), np.radians(np.asarray(lon, float))
    return np.column_stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)])


def monthly_normals(normals, lat, lon, elev, key="t2m"):
    """Normal monthly mean temperature (or `key`: "prectotcorr", rain in mm/day), points x 12.

    Inverse-distance mean of the four nearest POWER cells, temperature moved to the
    point's elevation (unmoved where it is unknown).
    """
    from scipy.spatial import cKDTree

    dist, near = cKDTree(_unit(normals["lat"], normals["lon"])).query(_unit(lat, lon), k=4)
    w = 1.0 / np.maximum(dist, 1e-9) ** 2
    w /= w.sum(axis=1, keepdims=True)
    dz = normals["elev"][near] - np.asarray(elev, float)[:, None]
    monthly = normals[key][near] + (LAPSE * np.nan_to_num(dz)[..., None] if key == "t2m" else 0.0)
    return (w[..., None] * monthly).sum(axis=1)


def daily_normals(normals, lat, lon, elev, first, n_days, key="t2m"):
    """monthly_normals per day, points x n_days from `first`: interpolated linearly
    between mid-months."""
    monthly = monthly_normals(normals, lat, lon, elev, key)
    doy = np.array([(first + timedelta(days=d)).timetuple().tm_yday for d in range(n_days)], float)
    ext = np.concatenate([[_MID[-1] - 365], _MID, [_MID[0] + 365]])
    month = np.concatenate([[11], np.arange(12), [0]])
    hi = np.searchsorted(ext, doy, side="right").clip(1, len(ext) - 1)
    frac = (doy - ext[hi - 1]) / (ext[hi] - ext[hi - 1])
    return monthly[:, month[hi - 1]] * (1 - frac) + monthly[:, month[hi]] * frac


def _cells(master, first, n_days, rain_cap=None):
    """Daily (Tmax + Tmin) / 2 per CELL from the region's days since `first` (score_history), one
    row group at a time, and the mean height of the points those days were fetched for.

    Two passes over a few columns: the first finds the cells, the second sums into a
    cells x days matrix, so a region's winter never sits in pandas at base resolution.
    Returns cell lattice indices (cy, cx), mean elevation, and the matrix (NaN = no data).
    With `rain_cap`, also the measured (ERA5) rain matrix: a base point's day counts
    only once measured and up to rain_cap mm, so a glitched point never reaches its
    cell's mean (NaN = nothing measured).
    """
    groups = [(pf, rg) for pf in score_history.parts(master, first) for rg in range(pf.num_row_groups)]

    def keys(df):
        cy = np.rint(df["Latitude"].to_numpy(float) / CELL).astype(np.int64)
        cx = np.rint(df["Longitude"].to_numpy(float) / CELL).astype(np.int64)
        return cy * 100_000 + cx  # |cx| < 1800, so the pair packs into one key

    found = [np.unique(keys(pf.read_row_group(rg, columns=["Latitude", "Longitude"]).to_pandas()))
             for pf, rg in groups]
    cell_keys = np.unique(np.concatenate(found)) if found else np.array([], np.int64)
    n = len(cell_keys)
    t_sum, t_cnt = np.zeros(n * n_days), np.zeros(n * n_days)
    e_sum, e_cnt = np.zeros(n), np.zeros(n)
    rain = rain_cap is not None
    r_sum, r_cnt = (np.zeros(n * n_days), np.zeros(n * n_days)) if rain else (None, None)
    if rain and "Rain Measured" not in groups[-1][0].schema_arrow.names:
        # Without it nothing counts as measured, and every season would read as normal.
        raise ValueError(f"{master} has no 'Rain Measured' column")
    for pf, rg in groups:
        df = pf.read_row_group(rg, columns=_COLS + (_RAIN_COLS if rain else [])).to_pandas()
        row = np.searchsorted(cell_keys, keys(df))
        elev = df["Elevation (m)"].to_numpy(float)
        ok = np.isfinite(elev)
        e_sum += np.bincount(row[ok], weights=elev[ok], minlength=n)
        e_cnt += np.bincount(row[ok], minlength=n)
        day = (pd.to_datetime(df["Date"]).dt.normalize() - pd.Timestamp(first)).dt.days.to_numpy()
        t = (df["Temperature (C) Max"].to_numpy(float) + df["Temperature (C) Min"].to_numpy(float)) / 2
        ok = (day >= 0) & (day < n_days) & np.isfinite(t)
        flat = row[ok] * n_days + day[ok]
        t_sum += np.bincount(flat, weights=t[ok], minlength=n * n_days)
        t_cnt += np.bincount(flat, minlength=n * n_days)
        if rain:
            r = df["TotalPrecipitation_mm"].to_numpy(float)
            ok = (day >= 0) & (day < n_days) & df["Rain Measured"].eq(True).to_numpy() & (r >= 0) & (r <= rain_cap)
            flat = row[ok] * n_days + day[ok]
            r_sum += np.bincount(flat, weights=r[ok], minlength=n * n_days)
            r_cnt += np.bincount(flat, minlength=n * n_days)
    with np.errstate(invalid="ignore", divide="ignore"):
        obs = (t_sum / t_cnt).reshape(n, n_days)
        elev = e_sum / e_cnt
        measured = (r_sum / r_cnt).reshape(n, n_days) if rain else None
    cy = np.floor_divide(cell_keys + 50_000, 100_000)
    if rain:
        return cy, cell_keys - cy * 100_000, elev, obs, measured
    return cy, cell_keys - cy * 100_000, elev, obs


def _fine(cy, cx, props, empty=None, reach=0):
    """The cells' `props` (name -> a number per cell) interpolated bilinearly to FINE x
    FINE sub-cells: (south, west, {name: grid}), grids with row 0 south and NaN off the
    drawn area. Small holes in the lattice are filled from their neighbours; past the
    region's edge the drawn area ends halfway to the next cell, its corners cut. It ends
    so too next to `empty`, the (cy, cx) of cells left out on purpose (outside the
    spectacle's climate, or no peak this year), which are never filled. `reach`: how many
    cells past the region's edge take the values of the nearest."""
    from scipy.ndimage import binary_closing, binary_dilation, distance_transform_edt, map_coordinates

    cy, cx = np.asarray(cy), np.asarray(cx)
    pad = GAP + 1
    y0, x0 = cy.min() - pad, cx.min() - pad
    shape = (cy.max() - y0 + pad + 1, cx.max() - x0 + pad + 1)
    rr, cc = np.meshgrid((np.arange(shape[0] * FINE) + 0.5) / FINE - 0.5,
                         (np.arange(shape[1] * FINE) + 0.5) / FINE - 0.5, indexing="ij")
    # Holes up to 2 * GAP cells wide (no base points under a farm or a town) take
    # their nearest cell's values, so the ground, not the lattice, draws the outline.
    have = np.zeros(shape, bool)
    have[cy - y0, cx - x0] = True
    filled = binary_closing(have, np.ones((3, 3), bool), iterations=GAP)
    if reach:
        filled = binary_dilation(filled, np.ones((3, 3), bool), iterations=reach)
    if empty is not None:
        ey, ex = np.asarray(empty[0], np.int64) - y0, np.asarray(empty[1], np.int64) - x0
        on = (ey >= 0) & (ey < shape[0]) & (ex >= 0) & (ex < shape[1])
        filled[ey[on], ex[on]] = False
    nearest = distance_transform_edt(~have, return_distances=False, return_indices=True)

    def fine(values):
        grid = np.zeros(shape)
        grid[cy - y0, cx - x0] = values
        grid = np.where(filled, grid[nearest[0], nearest[1]], 0.0)
        return map_coordinates(grid, [rr, cc], order=1)

    weight = fine(1.0)
    inside = weight >= 0.5
    with np.errstate(invalid="ignore", divide="ignore"):
        grids = {k: np.where(inside, fine(np.asarray(v, float)) / weight, np.nan) for k, v in props.items()}
    return (y0 - 0.5) * CELL, (x0 - 0.5) * CELL, grids


def _bands(cy, cx, props, ground, steps=None, empty=None):
    """One feature per combination of `props` (name -> a number per cell, such as the
    peak day), on `ground` (towns, woods, desert), each rounded to its `steps` (1).

    The values are interpolated to sub-cells (_fine) and rounded, so a band's edge runs
    smoothly between the cells instead of along their squares. `empty`: the cells left
    out on purpose, which _fine does not fill.
    """
    import geopandas as gpd

    cy, cx = np.asarray(cy), np.asarray(cx)
    squares = shapely.box((cx - 0.5) * CELL, (cy - 0.5) * CELL, (cx + 0.5) * CELL, (cy + 0.5) * CELL)
    near = np.unique(shapely.STRtree(ground.geometry.values).query(squares, predicate="intersects")[0])
    if not len(near):
        return gpd.GeoDataFrame({k: [] for k in props}, geometry=[], crs="EPSG:4326")
    south, west, grids = _fine(cy[near], cx[near], {k: np.asarray(v, float)[near] for k, v in props.items()}, empty)
    inside = np.isfinite(next(iter(grids.values())))
    steps = {k: (steps or {}).get(k, 1) for k in props}
    values = np.column_stack([np.rint(grids[k][inside] / steps[k]) for k in props]).astype(np.int64)
    combos, label = np.unique(values, axis=0, return_inverse=True)
    grid = np.zeros(inside.shape, np.int64)
    grid[inside] = label.ravel() + 1
    # Each row's runs of one label become strips, unioned per label.
    edge = np.diff(grid, axis=1, prepend=-1) != 0
    row, start = np.nonzero(edge)
    stop = np.r_[start[1:], 0]
    stop[np.r_[row[1:] != row[:-1], True]] = grid.shape[1]
    lab = grid[row, start]
    keep = lab > 0
    row, start, stop, lab = row[keep], start[keep], stop[keep], lab[keep]
    step = CELL / FINE
    strips = shapely.box(west + start * step, south + row * step, west + stop * step, south + (row + 1) * step)
    order = np.argsort(lab, kind="stable")
    parts = np.split(strips[order], np.flatnonzero(np.diff(lab[order])) + 1)
    bands = gpd.GeoDataFrame({k: combos[:, i] * steps[k] for i, k in enumerate(props)},
                             geometry=[shapely.union_all(p) for p in parts], crs="EPSG:4326")
    w, s, e, n = bands.total_bounds
    bands = gpd.overlay(bands, ground.cx[w:e, s:n][["geometry"]], how="intersection", keep_geom_type=True)
    return bands.dissolve(by=list(props), as_index=False)


def _sample(cy, cx, props, pieces, steps=None, empty=None):
    """`pieces` (the land-cover polygons a species layer is drawn on, with their own
    columns) each with the cells' `props` at its middle, interpolated as for _bands and
    rounded to `steps` (1); pieces off the drawn area are dropped. For a ground too fine
    to cut into bands. `empty`: the (cy, cx) of cells left out on purpose (outside the
    spectacle's climate, or no peak this year). A piece whose middle lies in one is
    dropped: a piece is drawn whole, so it goes by the cell its middle lies in (a band
    instead ends halfway to such a cell, see _fine)."""
    import geopandas as gpd

    south, west, grids = _fine(cy, cx, props)
    step = CELL / FINE
    middle = pieces.geometry.representative_point()
    my, mx = middle.y.to_numpy(), middle.x.to_numpy()
    i = np.floor((my - south) / step).astype(np.int64)
    j = np.floor((mx - west) / step).astype(np.int64)
    first = next(iter(grids.values()))
    ok = (i >= 0) & (i < first.shape[0]) & (j >= 0) & (j < first.shape[1])
    ok[ok] = np.isfinite(first[i[ok], j[ok]])
    if empty is not None:  # cells packed as _cells packs them
        cell = np.rint(my / CELL).astype(np.int64) * 100_000 + np.rint(mx / CELL).astype(np.int64)
        ok &= ~np.isin(cell, np.asarray(empty[0], np.int64) * 100_000 + np.asarray(empty[1], np.int64))
    steps = {k: (steps or {}).get(k, 1) for k in props}
    values = {k: np.rint(grids[k][i[ok], j[ok]] / steps[k]) * steps[k] for k in props}
    own = {c: pieces[c].to_numpy()[ok] for c in pieces.columns if c != pieces.geometry.name}
    return gpd.GeoDataFrame({**own, **values}, geometry=pieces.geometry.values[ok], crs="EPSG:4326")


def sampler(land, cy, cx, props, drawn, steps=None):
    """A function that gives pieces of `land` the cells' `props` at their middle and drops those off the drawn area.
    `drawn`: how much of each cell is, 0 to 1. On a land file with zooms the pieces also get a `strength`, from none in
    the middle of a cell left out to full (no `strength` at all) in the middle of one drawn, so that the edge fades out
    where cells drawn or not would end in 10 km squares. Zoomed out, a piece takes the mean around it, as wide as the
    forecast's (score_around)."""
    cy, cx, drawn = np.asarray(cy), np.asarray(cx), np.asarray(drawn, float)
    if not is_zoomed(land):
        on = drawn > 0
        return lambda pieces: _sample(cy[on], cx[on], {k: v[on] for k, v in props.items()}, pieces, steps,
                                      empty=(cy[~on], cx[~on]))
    from scipy.ndimage import gaussian_filter

    steps = {**dict.fromkeys(props, 1), **(steps or {}), "strength": 0.1}
    known = np.all([np.isfinite(v) for v in props.values()], axis=0)
    # One cell further out than bands go: on a headland past the last place the land is there to end it.
    south, west, close = _fine(cy[known], cx[known], {k: v[known] for k, v in {**props, "strength": drawn}.items()},
                               reach=1)
    step, inside = CELL / FINE, np.isfinite(close["strength"])
    grids = {}

    def grids_at(zoom):
        if zoom >= CLOSE:
            return close
        if zoom not in grids:
            around = lambda grid: gaussian_filter(grid, cell_size(zoom) / step, mode="constant")
            with np.errstate(invalid="ignore", divide="ignore"):
                weight = around(inside.astype(float))
                grids[zoom] = {k: np.where(inside, around(np.where(inside, v, 0.0)) / weight, np.nan)
                               for k, v in close.items()}
        return grids[zoom]

    def sample(pieces):
        middle = pieces.geometry.representative_point()
        i = np.floor((middle.y.to_numpy() - south) / step).astype(np.int64)
        j = np.floor((middle.x.to_numpy() - west) / step).astype(np.int64)
        on = (i >= 0) & (i < inside.shape[0]) & (j >= 0) & (j < inside.shape[1])
        values, zoom = {k: np.full(len(pieces), np.nan) for k in close}, pieces["zoom"].to_numpy()
        for z in np.unique(zoom[on]):
            at = on & (zoom == z)
            for k, grid in grids_at(int(z)).items():
                values[k][at] = np.rint(grid[i[at], j[at]] / steps[k]) * steps[k]
        out = pieces.assign(**values)[values["strength"] > 0]
        return out.assign(strength=out["strength"].round(1).where(out["strength"] < 0.95))

    return sample


def in_mask(stem, lat, lon):
    """Whether each point lies in a cell of the grid in backend/generated/<stem>.npz, such as a plant's range."""
    m = np.load(r2.generated(_BACKEND / "generated" / f"{stem}.npz"))
    lat0, lon0, step, grid = float(m["lat0"]), float(m["lon0"]), float(m["step"]), m["mask"].astype(bool)
    i = np.floor((np.asarray(lat, float) - lat0) / step).astype(int)
    j = np.floor((np.asarray(lon, float) - lon0) / step).astype(int)
    inside = (i >= 0) & (i < grid.shape[0]) & (j >= 0) & (j < grid.shape[1])
    out = np.zeros(len(i), bool)
    out[inside] = grid[i[inside], j[inside]]
    return out


def share_inside(inside, cy, cx):
    """How much of each cell lies `inside` (a function of lat and lon), from the middles of its quarters."""
    quarter = CELL / 4
    return np.mean([inside(cy * CELL + dy, cx * CELL + dx) for dy in (-quarter, quarter) for dx in (-quarter, quarter)],
                   axis=0)


def pieces_of(land, classes):
    """The pieces of a land file with zooms whose land cover is one of `classes`, part by part."""
    return (part.loc[part["raster_val"].isin(classes)].drop(columns="raster_val") for part in land)


def _tippecanoe(geojson, mbtiles, layer, options=("-z10", "--detect-shared-borders")):
    """Town-sized shapes keep their outline to zoom 10. The forecast's settings (z6,
    -d9, simplification 4) are tuned for the species mesh and shave a town to a shard.
    Neighbouring bands are simplified along their shared borders alike, so lower
    zooms smooth the steps without opening gaps between them."""
    exe = shutil.which("tippecanoe")
    if exe is None:
        print("tippecanoe not found; bloom tiles skipped.")
        return
    subprocess.run([exe, "-o", str(mbtiles), "-l", layer, *options, "--force", "--drop-densest-as-needed",
                    str(geojson)], check=True)


def _tippecanoe_mesh(geojson, mbtiles, layer):
    """A mesh of land-cover pieces (fall foliage's woods), tiled as the species forecast
    is (z6, -d9, simplification 4), so it looks like it and stays as small."""
    _tippecanoe(geojson, mbtiles, layer, ("-z6", "--simplification=4", "-d9"))


def _tippecanoe_zoomed(geojson, mbtiles, layer):
    """Pieces of a land file with a `zoom` column, tiled as the species forecast's are."""
    _tippecanoe(geojson, mbtiles, layer, ZOOMED_TILES)


def is_zoomed(land):
    """Whether `land` is a land file with a `zoom` column (maplayer.ZoomedLand), which comes in parts: whole, southern
    Europe's 1.9 million pieces took 4 GB."""
    return not isinstance(land, pd.DataFrame)


def parts(land):
    """`land` one GeoDataFrame after the other."""
    return land if is_zoomed(land) else [land]


def mesh_tiler(land):
    """How a spectacle on the pieces of `land` is tiled: as the species forecast on the same pieces."""
    return _tippecanoe_zoomed if is_zoomed(land) else _tippecanoe_mesh


def smoothed(pieces, tolerance):
    """The outlines of `pieces` thinned as the species forecast's are; those of a land file with zooms already are.
    Simplified multi-part pieces often cross themselves; buffer(0) mends them, where dropping them, as the forecast
    does, lost three in four woods. Some of Australia/New Zealand's are invalid before that (a hole outside its shell,
    where buffer(0) raises), so they are made valid first."""
    if "zoom" in pieces:
        return pieces
    thin = pieces.geometry.simplify(tolerance, preserve_topology=True).make_valid().buffer(0)
    return pieces.set_geometry(thin)[~thin.is_empty]


def load_normals(region_code):
    return dict(np.load(r2.generated(_BACKEND / "generated" / f"bloom_normals_{NORMALS_MACRO[region_code]}.npz")))


def load_ground(stem, region_code):
    """Where a spectacle is drawn: backend/generated/<stem>_<EU|US>.parquet or .geojson."""
    import geopandas as gpd

    path = _BACKEND / "generated" / f"{stem}_{NORMALS_MACRO[region_code]}"
    parquet = r2.generated(path.with_suffix(".parquet"))
    if parquet.exists():
        return gpd.read_parquet(parquet)
    return gpd.read_file(r2.generated(path.with_suffix(".geojson")))


def _as_geojson(features):
    """Each feature as GeoJSON text; the pieces of a land file with zooms for the tiles of their own zoom."""
    if "zoom" not in features:
        yield from map(json.dumps, features.iterfeatures())
        return
    own = features.drop(columns=["zoom", features.geometry.name])
    shapes = shapely.to_geojson(shapely.transform(features.geometry.values, lambda xy: xy.round(5)))    # to the metre
    for zoom, shape, *values in zip(features["zoom"], shapes, *(own[c].tolist() for c in own)):
        props = {k: v for k, v in zip(own, values) if v == v}
        yield (f'{{"type": "Feature", "tippecanoe": {json.dumps(tile_zooms(zoom))}, '
               f'"properties": {json.dumps(props)}, "geometry": {shape}}}')


def publish(features, region_code, tiles, r2_prefix, to_pmtiles, upload, build_mbtiles=_tippecanoe):
    """Tile `features` (a GeoDataFrame, or several one after the other) as `<region>_<tiles>.pmtiles` (layer
    `<region>_<tiles>`) and upload it next to the forecast's. Returns the number of features."""
    name = f"{region_code}_{tiles}"
    with tempfile.TemporaryDirectory() as tmpdir:
        geojson, mbtiles, pmtiles = (Path(tmpdir) / f"{name}.{ext}" for ext in ("geojson", "mbtiles", "pmtiles"))
        # Streamed feature by feature, as the forecast is: a ground of pieces runs to 100,000s.
        count = 0
        with open(geojson, "w", encoding="utf-8") as f:
            f.write('{"type": "FeatureCollection", "features": [')
            for part in [features] if isinstance(features, pd.DataFrame) else features:
                for feature in _as_geojson(part):
                    f.write((", " if count else "") + feature)
                    count += 1
            f.write("]}")
        if not count:
            return 0
        build_mbtiles(geojson, mbtiles, name)
        if Path(mbtiles).exists() and to_pmtiles(mbtiles, pmtiles):
            upload(pmtiles, f"{r2_prefix}/{name}.pmtiles")
    return count


def build_peaks(master_path, region_code, r2_prefix, to_pmtiles, upload, *, label, tiles, season, peak_index,
                latest_normal_peak, ground, mask=None, build_mbtiles=None, today=None, normals=None):
    """Build and upload `<region>_<tiles>.pmtiles` for a spectacle timed by temperature
    alone: `peak_index(tmean, normal)` over its `season`, on observed days then normals
    (`tmean`) and on normals alone (`normal`, for a model that moves a normal date).

    to_pmtiles(mbtiles, pmtiles) -> bool and upload(path, key) are the calling
    MapLayer script's own helpers. A cell is drawn on `ground` only, and only where
    a normal year peaks by `latest_normal_peak` (month, day). On pieces with zooms (one
    GeoDataFrame after the other) it is drawn as the forecast is, and fades out along
    the edge of `mask` (in_mask's stem). Returns a small summary, or None out of season.
    """
    today = today or date.today()
    span = season(today)
    if span is None:
        print(f"{label}: out of season on {today}, skipped.")
        return None
    first, last = span
    n_days = (last - first).days + 1
    if normals is None:
        normals = load_normals(region_code)

    cy, cx, elev, obs = _cells(master_path, first, n_days)
    normal = daily_normals(normals, cy * CELL, cx * CELL, elev, first, n_days)
    tmean = np.where(np.isfinite(obs), obs, normal)
    del obs
    # The normal year decides where it grows, this year's weather when it peaks.
    grows = peak_index(normal, normal) <= (date(last.year, *latest_normal_peak) - first).days
    peak = (first - EPOCH).days + peak_index(tmean, normal)
    del normal
    # Every place with a peak stays all season, green once it is done: one that
    # vanished after its bloom read as a place without any.
    drawn = np.isfinite(peak) & grows
    print(f"{label} {region_code}: {int(drawn.sum())} of {len(peak)} cells drawn "
          f"({int(np.isnan(peak).sum())} without a peak, "
          f"{int((np.isfinite(peak) & ~grows).sum())} outside its climate)")
    features = []
    if is_zoomed(ground):
        share = drawn * (share_inside(lambda lat, lon: in_mask(mask, lat, lon), cy, cx) if mask else 1.0)
        if share.any():
            features = map(sampler(ground, cy, cx, {"peak": peak}, share, {"peak": PEAK_STEP}), ground)
    elif drawn.any():
        features = _bands(cy[drawn], cx[drawn], {"peak": peak[drawn]}, ground, {"peak": PEAK_STEP},
                          empty=(cy[~drawn], cx[~drawn]))
    bands = publish(features, region_code, tiles, r2_prefix, to_pmtiles, upload,
                    build_mbtiles or (_tippecanoe_zoomed if is_zoomed(ground) else _tippecanoe))
    return {"cells": len(peak), "drawn": int(drawn.sum()), "bands": bands}


def build_bloom(master_path, region_code, r2_prefix, to_pmtiles, upload,
                *, build_mbtiles=_tippecanoe, today=None, normals=None, towns=None):
    """Build and upload `<region>_bloom.pmtiles`, on towns."""
    today = today or date.today()
    south = region_code in SOUTH
    span = season_south if south else season
    if towns is None and span(today) is not None:
        towns = load_ground("bloom_towns", region_code)
    return build_peaks(master_path, region_code, r2_prefix, to_pmtiles, upload, label="Bloom", tiles="bloom",
                       season=span, peak_index=lambda t, _: peak_index(t, FORCING[MAP_VARIETY]),
                       latest_normal_peak=LATEST_NORMAL_PEAK_SOUTH if south else LATEST_NORMAL_PEAK,
                       ground=towns, build_mbtiles=build_mbtiles, today=today, normals=normals)


def _spectacles():
    """(name, regions, season, build) for every spectacle, cherry blossom first."""
    import bluebell
    import foliage
    import heather
    import superbloom
    import wattle

    return [("cherry_blossom", frozenset(NORMALS_MACRO) - SOUTH, season, build_bloom),
            ("cherry_blossom", SOUTH, season_south, build_bloom),
            ("bluebell", bluebell.REGIONS, bluebell.season, bluebell.build_bluebell),
            ("heather", heather.REGIONS, heather.season, heather.build_heather),
            ("superbloom", superbloom.REGIONS, superbloom.season, superbloom.build_superbloom),
            ("foliage", foliage.REGIONS, foliage.season, foliage.build_foliage),
            ("foliage", foliage.SOUTH, foliage.season_south, foliage.build_foliage),
            ("wattle", wattle.SOUTH, wattle.season_south, wattle.build_wattle),
            ("mimosa", wattle.NORTH, wattle.season_north, wattle.build_wattle)]


def build_spectacles(master_path, region_code, r2_prefix, to_pmtiles, upload, *, today=None, spectacles=None,
                     land=None):
    """Build every spectacle drawn in this region and in season.

    Each MapLayer script calls this once at its end. A spectacle that fails is printed
    while the others still run. `land` loads the land-cover pieces the region's species
    layers are drawn on (`raster_val` and geometry) for the builders that take them, once and only if one is
    in season. Returns {name: that builder's summary, or None if it failed}.
    """
    import traceback

    today = today or date.today()
    due = [(name, build) for name, regions, in_season, build in (spectacles or _spectacles())
           if region_code in regions and in_season(today)]
    if not due:
        print(f"Spectacles: none in season on {today}, skipped.")
        return {}
    out, pieces = {}, None
    for name, build in due:
        try:
            extra = {}
            if land is not None and "land" in inspect.signature(build).parameters:
                pieces = land() if pieces is None else pieces
                extra = {"land": pieces}
            out[name] = build(master_path, region_code, r2_prefix, to_pmtiles, upload, today=today, **extra)
        except Exception:
            traceback.print_exc()
            out[name] = None
    return out
