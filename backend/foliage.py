"""Fall foliage: a peak-colour forecast for the US, Europe, Australia and New Zealand (roadmap #272 step 5).

Leaves turn as the season cools. From 15 August, each day adds how far its mean falls
below BASE, and the peak is the day the sum reaches the requirement. At 33 °C nearly
every day counts, so the sum is a cooling clock rather than a physiological threshold:
about 2.5-3 days later per 1 °C warmer. West of WEST_LON the requirement changes: the
aspens of the Rockies (cells from ASPEN_MIN_ELEV up) turn on a smaller sum than the
eastern hardwoods, the Pacific lowlands' oaks and maples (west of PACIFIC_LON) on a
larger one; the interior lowlands keep the eastern one. A photoperiod term added
nothing.

Europe keeps the clock but not the US requirement: its peak, as people photograph it, is
a later stage, about when half the beech leaves have fallen at the stations, two weeks
after half are coloured. So the temperate forests take EU_REQUIREMENT, and the boreal
north its smaller one, with a ramp across BOREAL_RAMP between them. The larch takes the temperate requirement; it
only needs its own ground.

Weather adds little over geography here: in the US the model beats one fixed date
clearly and a latitude + elevation line only a little, and its year-to-year skill is
weak; in Europe the year-to-year evidence comes from the station networks alone. Fitted on
iNaturalist "colored leaves" records and NASA POWER temperatures, checked on PhenoCam
and USA-NPN (the US) and the DWD and MeteoSwiss phenology networks (Europe):
funges-lab/species/2026-10-11-fall-foliage.md, from backend/tools/calibrate_foliage.py and
calibrate_foliage_eu.py.

Drawn on the deciduous and mixed forest pieces the region's species layers are drawn on
(NLCD 41, 43 in the US; CORINE 311, 313 in Europe, and the larch's 312), handed over by
the MapLayer script, each coloured by the forecast at its middle.

Australia and New Zealand run the same clock half a year on, from 15 February, on their own
requirement: their autumn colour is planted (maples, oaks, liquidambar, ginkgo, birches,
poplars), and both northern numbers missed it, the US one by two weeks early, Europe's by one
week late. Fitted on iNaturalist records whose photos show the colour and checked between the
two countries, it beats one fixed date; Tasmania's deciduous beech, Nothofagus gunnii, takes
its own, larger requirement, though on four places it is no better than a date:
funges-lab/species/2026-12-18-fall-foliage-anz.md, from backend/tools/calibrate_foliage_anz.py.
The planted trees are drawn where they are recorded: on the towns, which the land cover
leaves out (backend/generated/foliage_towns_ANZ.geojson), and on the trees outside native
forest and New Zealand's urban parkland, pine plantations left out; the beech on the native
forest and trees around its records (foliage_ground_ANZ.npz; both from data_tools'
build_spectacle_ground.py).
"""
from __future__ import annotations

import os
from datetime import date

import numpy as np
import pandas as pd

import bloom
import r2

START = 45  # 15 August, as an index in a season from 1 July (15 February from 1 January in the south)
BASE = 33.0  # °C, daily mean
REQUIREMENT = 1031.0  # °C·days below BASE: the eastern hardwoods (and the interior west's lowlands)
WEST_LON = -102.0  # west of this, the requirement depends on the cell:
ASPEN_MIN_ELEV = 1500.0  # m: ... from this high, the aspens' ...
ASPEN_REQUIREMENT = 897.0
PACIFIC_LON = -116.0  # ... and lower, west of this, the Pacific lowlands' oaks, maples and cottonwoods'
PACIFIC_REQUIREMENT = 1247.0  # (the eastern one ran 9-10 days early there: 99 cell-years)
LAND = (41, 43)  # NLCD deciduous and mixed forest
SIMPLIFY = 0.01  # degrees: the pieces simplified as the species forecast's are, so they look alike
# A cell is drawn only where a normal year peaks by this day (month, day): that hides Florida,
# the Gulf coast, south Texas and the low deserts (4.4% of USE's cells, 1.1% of USW's). In
# Australia, 7 June keeps every record whose photo shows the colour but one (Perth's peak on
# 5-6 June, Sydney's on 31 May; a ginkgo in the Bellinger valley on 8 June) and hides the
# subtropical coast north of Coffs Harbour (Brisbane 15 June, Byron Bay 21 June).
LATEST_NORMAL_PEAK = {"US": (11, 30), "EU": (11, 30), "ANZ": (6, 7)}
# Europe (CORINE): the temperate forests, and the boreal north, with a ramp between them.
EU_REQUIREMENT = 1539.0  # stations: beech leaf fall 1,501 (DWD), 1,525 (MeteoSwiss); larch needles 1,482
BOREAL_REQUIREMENT = 869.0  # Fennoscandia's birch, rowan and aspen
# The requirement moves evenly between these latitudes. A cut at 60 N moved the peak about four weeks
# from one cell to the next and drew a straight line across Norway, Sweden and Finland. The ramp fits
# better (LOYO 11.15 d against 11.67): the cut ran 8 days late at 54-60 N, the Baltics, northern Britain
# and southern Scandinavia, and the DWD beech stations north of 53 N keep their fit (calibrate_foliage_eu.py,
# section 1). No calibration cell lies at 58-60 N.
BOREAL_RAMP = (54.0, 61.0)
EU_LAND = (311, 313)  # CORINE broadleaf and mixed forest
LARCH_LAND = 312  # CORINE coniferous, drawn where it is larch: its middle in a host-cover cell
# where larch is at least a tenth of the trees (backend/generated/larch_mask_EU.npz), or in
# the Alps from LARCH_ALPS_MIN_ELEV up (the host cover gives the Dolomites 2%).
ALPS = (5.0, 43.5, 16.5, 48.2)  # west, south, east, north
LARCH_ALPS_MIN_ELEV = 1300.0  # m, the cell's mean elevation at the piece's middle
# Australia and New Zealand: the planted colour trees (1,367-1,373 in every variant of the fit)
# and N. gunnii (30 April - 1 May in a normal year at Mt Field and Cradle Mountain, the
# "turning of the fagus").
ANZ_REQUIREMENT = 1373.0
FAGUS_REQUIREMENT = 1784.0
ANZ_LAND = (612, 632)  # trees outside native forest; urban parkland (New Zealand)
FAGUS_LAND = (611, 612)  # native forest, trees outside it: the beech's low thickets are mapped as either
REGIONS = frozenset({"use", "usw", "ne", "se"})
SOUTH = frozenset({"anz"})


def season(today):
    """1 July - 31 December of `today`'s year, or None before 1 September. Shown to 31 December:
    Europe's south (Andalusia, Portugal, Sicily) peaks in the second half of November in a
    normal year, and in December in a warm one; the US shows its leaves falling."""
    if today.month < 9:
        return None
    return date(today.year, 7, 1), date(today.year, 12, 31)


def season_south(today):
    """1 January - 30 June of `today`'s year, or None outside 1 March - 30 June: Australia and
    New Zealand."""
    if not 3 <= today.month <= 6:
        return None
    return date(today.year, 1, 1), date(today.year, 6, 30)


def requirement_of(lon, elev):
    """Each US cell's requirement from its longitude and mean elevation (NaN counts as low)."""
    lon, high = np.asarray(lon, float), np.nan_to_num(np.asarray(elev, float)) >= ASPEN_MIN_ELEV
    return np.where(lon >= WEST_LON, REQUIREMENT,
                    np.where(high, ASPEN_REQUIREMENT, np.where(lon < PACIFIC_LON, PACIFIC_REQUIREMENT, REQUIREMENT)))


def eu_requirement_of(lat):
    """Each European cell's requirement from its latitude."""
    return np.interp(np.asarray(lat, float), BOREAL_RAMP, (EU_REQUIREMENT, BOREAL_REQUIREMENT))


def larch_mask():
    """The host-cover cells where larch is at least a tenth of the trees: (lat0, lon0, step, mask)."""
    m = np.load(r2.generated(bloom._BACKEND / "generated" / "larch_mask_EU.npz"))
    return float(m["lat0"]), float(m["lon0"]), float(m["step"]), m["mask"].astype(bool)


def _at(grid, lat0, lon0, step, lat, lon):
    """`grid` (row 0 south, cells of `step` from the corner lat0, lon0) at the points, False off it."""
    i = np.floor((np.asarray(lat, float) - lat0) / step).astype(int)
    j = np.floor((np.asarray(lon, float) - lon0) / step).astype(int)
    inside = (i >= 0) & (i < grid.shape[0]) & (j >= 0) & (j < grid.shape[1])
    out = np.zeros(len(i), bool)
    out[inside] = grid[i[inside], j[inside]]
    return out


def is_larch(lat, lon, elev):
    """Whether a CORINE 312 piece with its middle here (and its cell this high) is larch."""
    lat, lon = np.asarray(lat, float), np.asarray(lon, float)
    lat0, lon0, step, mask = larch_mask()
    alps = (lon >= ALPS[0]) & (lat >= ALPS[1]) & (lon < ALPS[2]) & (lat < ALPS[3])
    high = np.nan_to_num(np.asarray(elev, float)) >= LARCH_ALPS_MIN_ELEV
    return _at(mask, lat0, lon0, step, lat, lon) | (alps & high)


def anz_ground():
    return np.load(r2.generated(bloom._BACKEND / "generated" / "foliage_ground_ANZ.npz"))


def tree_elevation(cy, cx):
    """The colour trees' ground height at each cell (bloom's lattice): the median of their
    records' within 10 km, NaN where none are."""
    g = anz_ground()
    keys, height = g["cells"], g["tree_elev"]
    want = np.asarray(cy, np.int64) * 100_000 + np.asarray(cx, np.int64)
    i = np.searchsorted(keys, want).clip(0, len(keys) - 1)
    return np.where(keys[i] == want, height[i], np.nan)


def anz_woods(land):
    """Australia/New Zealand's pieces of `land` to colour, with `fagus` True for the beech's: the
    ANZ_LAND pieces with their middle where the colour trees are recorded, the FAGUS_LAND ones
    with it near N. gunnii's records (the beech's first where both hold)."""
    g = anz_ground()
    corner = float(g["lat0"]), float(g["lon0"]), float(g["step"])
    woods = land.loc[land["raster_val"].isin((*ANZ_LAND, *FAGUS_LAND)), ["raster_val", "geometry"]]
    middle = woods.geometry.representative_point()
    lat, lon = middle.y.to_numpy(), middle.x.to_numpy()
    fagus = _at(g["fagus"], *corner, lat, lon) & woods["raster_val"].isin(FAGUS_LAND).to_numpy()
    colour = _at(g["colour"], *corner, lat, lon) & woods["raster_val"].isin(ANZ_LAND).to_numpy()
    return woods[fagus | colour].assign(fagus=fagus[fagus | colour])


def peak_index(tmean, requirement=REQUIREMENT):
    """Index of the peak day in each row of `tmean` (points x days from 1 July), NaN if
    none; `requirement` is one number or one per row."""
    cold = np.cumsum(np.maximum(BASE - tmean[:, START:], 0.0), axis=1)
    done = cold >= np.asarray(requirement, float).reshape(-1, 1)
    idx = done.argmax(axis=1).astype(float) + START
    idx[~done.any(axis=1)] = np.nan
    return idx


def build_foliage(master_path, region_code, r2_prefix, to_pmtiles, upload,
                  *, land=None, build_mbtiles=None, today=None, normals=None):
    """Build and upload `<region>_foliage.pmtiles` on the woods of `land` (the MapLayer
    script's land-cover pieces, `raster_val` and geometry), in Australia and New Zealand on
    their towns too, tiled as cherry blossom's (the woods as the species forecast). Returns a
    small summary, or None out of season or without land."""
    today = today or date.today()
    macro = bloom.NORMALS_MACRO[region_code]
    if build_mbtiles is None:
        build_mbtiles = bloom._tippecanoe if macro == "ANZ" else bloom._tippecanoe_mesh
    span = (season_south if region_code in SOUTH else season)(today)
    if span is None:
        print(f"Foliage: out of season on {today}, skipped.")
        return None
    if land is None:
        print("Foliage: no land cover handed over, skipped.")
        return None
    first, last = span
    n_days = (last - first).days + 1
    if normals is None:
        normals = bloom.load_normals(region_code)

    local, downloaded = bloom._local_master(master_path)
    try:
        cy, cx, elev, obs = bloom._cells(local, first, n_days)
    finally:
        if downloaded:
            os.unlink(local)
    normal = bloom.daily_normals(normals, cy * bloom.CELL, cx * bloom.CELL, elev, first, n_days)
    tmean = np.where(np.isfinite(obs), obs, normal)
    del obs
    if macro == "EU":
        requirement = eu_requirement_of(cy * bloom.CELL)
    elif macro == "US":
        requirement = requirement_of(cx * bloom.CELL, elev)
    else:
        requirement = ANZ_REQUIREMENT
        fagus_peak = peak_index(tmean, FAGUS_REQUIREMENT)  # the beech on its cell's height
        # The planted trees at their own height, as calibrated: a cell's base points often sit on
        # its hills, which put Bright's peak two weeks early.
        lift = bloom.LAPSE * np.nan_to_num(elev - tree_elevation(cy, cx))
        normal += lift[:, None]
        tmean += lift[:, None]
    grows = peak_index(normal, requirement) <= (date(last.year, *LATEST_NORMAL_PEAK[macro]) - first).days
    del normal
    day0 = (first - bloom.EPOCH).days
    peak = day0 + peak_index(tmean, requirement)
    drawn = np.isfinite(peak) & grows
    props = {"peak": peak[drawn], "elev": np.nan_to_num(elev[drawn])}
    if macro == "ANZ":
        woods = anz_woods(land)
        props["fagus_peak"] = (day0 + fagus_peak)[drawn]
    else:
        classes = (*EU_LAND, LARCH_LAND) if macro == "EU" else LAND
        woods = land.loc[land["raster_val"].isin(classes), ["raster_val", "geometry"]]
    features = []
    if drawn.any():
        steps = {"peak": bloom.PEAK_STEP, "fagus_peak": bloom.PEAK_STEP}
        features = bloom._sample(cy[drawn], cx[drawn], props, woods, steps, empty=(cy[~drawn], cx[~drawn]))
        if macro == "EU":
            middle = features.geometry.representative_point()
            conifer = features["raster_val"].to_numpy() == LARCH_LAND
            larch = is_larch(middle.y.to_numpy(), middle.x.to_numpy(), features["elev"].to_numpy())
            features = features[~conifer | larch]
        if macro == "ANZ":
            features["peak"] = np.where(features["fagus"], features["fagus_peak"], features["peak"])
            features = features[np.isfinite(features["peak"])]
        features = features.drop(columns=["raster_val", "elev", "fagus", "fagus_peak"], errors="ignore")
        # Simplified multi-part pieces often cross themselves; buffer(0) mends them, where
        # dropping them, as the forecast does, lost three in four woods. Some of Australia/New
        # Zealand's are invalid before that (a hole outside its shell, where buffer(0) raises),
        # so they are made valid first, as wattle's.
        features["geometry"] = features.geometry.simplify(SIMPLIFY, preserve_topology=True).make_valid().buffer(0)
        features = features[~features.is_empty]
    print(f"Foliage {region_code}: {int(drawn.sum())} of {len(peak)} cells drawn, "
          f"{len(features)} of {len(woods)} wood pieces coloured")
    if macro == "ANZ" and drawn.any():
        ground = bloom.load_ground("foliage_towns", region_code)
        towns = bloom._bands(cy[drawn], cx[drawn], {"peak": peak[drawn]}, ground, {"peak": bloom.PEAK_STEP},
                             empty=(cy[~drawn], cx[~drawn]))
        print(f"Foliage {region_code}: {len(towns)} town bands")
        features = pd.concat([features, towns], ignore_index=True)
    pieces = bloom.publish(features, region_code, "foliage", r2_prefix, to_pmtiles, upload, build_mbtiles)
    return {"cells": len(peak), "drawn": int(drawn.sum()), "pieces": pieces}
