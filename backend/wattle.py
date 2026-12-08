"""Wattle in bloom (Australia and New Zealand) and its northern twin, mimosa (Europe and the
US West): when golden and silver wattle (Acacia pycnantha, A. dealbata) flower en masse.

The peak is forecast from the weather, as cherry blossom's is (peak_index): degree-days reach
a requirement, counted from a day in the winter (in the north, once the autumn has cooled).
Mimosa in Europe: from 1 November, once 40 days have had a mean below 16 °C, 562 °C·days above
0 °C. A normal year then peaks in late January in Lisbon, early February on the Riviera,
mid-February in Galicia and later where the winter is colder; a mild winter brings it forward.
The US West runs the same form fitted on Europe and California together (60 days, 412 °C·days):
California alone, one climate, cannot tell a model from a date. Wattle in Australia/New
Zealand: 425 °C·days above 0 °C from 1 July, early August in Adelaide, mid-August in Melbourne,
late August in Canberra. Where a normal year peaks after LATEST_NORMAL_PEAK (15 April, in the
south 15 October), mountains within the mask, nothing is drawn.

Fitted with backend/tools/calibrate_wattle.py on NASA POWER temperatures and the iNaturalist
records that show the trees in flower (annotated, or by their photo: data_tools'
wattle_flower_photos.py). On held-out years and between regions it beats one fixed date, which
the plain records had suggested only because they follow the months people record in, not the
bloom: funges-lab/species/2026-12-08-wattle-mimosa-photos.md.

Drawn as fall foliage is, on the land pieces the region's species layers are drawn on,
handed over by the MapLayer script: the bush and woods of LAND, where the wattles are
recorded en masse (backend/generated/wattle_mask_<ANZ|EU|US>.npz, from data_tools'
build_spectacle_ground.py: their share of plant records within 50 km at least a tenth of
their typical share, and at least 100 of their records within 50 km), each piece coloured
by the forecast at its middle.
"""
from __future__ import annotations

import os
from datetime import date

import numpy as np

import bloom
import r2

# peak_index's constants by normals. `start` is a day of the series the model reads: from
# 1 January in the south, from 1 October before the winter in the north.
MODEL = {"ANZ": dict(start=181, base=0.0, forcing=425.0),  # 1 July (30 June in a leap year)
         "EU": dict(start=31, below=16.0, days=40, base=0.0, forcing=562.0),  # 1 November
         "US": dict(start=31, below=16.0, days=60, base=0.0, forcing=412.0)}
# Month, day: where a normal year (1991-2020) peaks later, the layer draws nothing. Colder than
# nearly every place the wattles are recorded (it leaves out 0.6% of Europe's records, none of
# California's, 0.3% of Australia's), it is mountains inside the mask, where the forecast would
# be an extrapolation.
LATEST_NORMAL_PEAK = {"ANZ": (10, 15), "EU": (4, 15), "US": (4, 15)}
SOUTH = frozenset({"anz"})
NORTH = frozenset({"se", "ne", "usw"})
# Australia/New Zealand: native forest, trees outside it, shrub. Europe (CORINE): broadleaf,
# coniferous and mixed forest, sclerophyllous scrub, woodland-shrub. US (NLCD): forest, shrub.
LAND = {"ANZ": (611, 612, 621), "EU": (311, 312, 313, 323, 324), "US": (41, 42, 43, 52)}
SIMPLIFY = 0.01  # degrees, as fall foliage's pieces


def season_south(today):
    """1 June - 31 October of `today`'s year, or None outside it: wattle in Australia/New Zealand."""
    if not 6 <= today.month <= 10:
        return None
    return date(today.year, 6, 1), date(today.year, 10, 31)


def season_north(today):
    """1 December - 30 April of `today`'s winter, or None outside it: mimosa in the north."""
    if 5 <= today.month <= 11:
        return None
    year = today.year + (today.month == 12)
    return date(year - 1, 12, 1), date(year, 4, 30)


def in_mask(lat, lon, macro):
    """Whether each point lies in a cell where the wattles are recorded en masse."""
    m = np.load(r2.generated(bloom._BACKEND / "generated" / f"wattle_mask_{macro}.npz"))
    lat0, lon0, step, grid = float(m["lat0"]), float(m["lon0"]), float(m["step"]), m["mask"].astype(bool)
    i = np.floor((np.asarray(lat, float) - lat0) / step).astype(int)
    j = np.floor((np.asarray(lon, float) - lon0) / step).astype(int)
    inside = (i >= 0) & (i < grid.shape[0]) & (j >= 0) & (j < grid.shape[1])
    out = np.zeros(len(i), bool)
    out[inside] = grid[i[inside], j[inside]]
    return out


def first_day(span, south):
    """Day 0 of the series the model reads: 1 January of the bloom year in the south, 1 October
    before the winter in the north (the calibration's seasons)."""
    return date(span[1].year, 1, 1) if south else date(span[1].year - 1, 10, 1)


def peak_index(tmean, start, base, forcing, below=0.0, days=0):
    """Index of the peak day in each row of `tmean` (points x days of the series), NaN if none:
    the first day the degree-days above `base` reach `forcing`, counted from `start`, or with
    `days` from the day `days` days with a mean below `below` have passed since `start`."""
    on = np.arange(tmean.shape[1]) >= start
    counting = on & (np.cumsum((tmean < below) & on, axis=1) >= days)
    heat = np.cumsum(np.where(counting, np.maximum(tmean - base, 0.0), 0.0), axis=1)
    done = counting & (heat >= forcing)
    idx = done.argmax(axis=1).astype(float)
    idx[~done.any(axis=1)] = np.nan
    return idx


def build_wattle(master_path, region_code, r2_prefix, to_pmtiles, upload,
                 *, land=None, build_mbtiles=bloom._tippecanoe_mesh, today=None, normals=None):
    """Build and upload `<region>_wattle.pmtiles` (Australia/New Zealand) or
    `<region>_mimosa.pmtiles` (the north) on the wattles' bush and woods in `land` (the
    MapLayer script's land-cover pieces, `raster_val` and geometry), each piece carrying the
    forecast peak at its middle as `peak`: this season's daily means so far, then the normals.
    Returns a small summary, or None out of season or without land."""
    today = today or date.today()
    south = region_code in SOUTH
    tiles, span = ("wattle", season_south(today)) if south else ("mimosa", season_north(today))
    if span is None:
        print(f"{tiles.capitalize()}: out of season on {today}, skipped.")
        return None
    if land is None:
        print(f"{tiles.capitalize()}: no land cover handed over, skipped.")
        return None
    first = first_day(span, south)
    n_days = (span[1] - first).days + 1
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
    macro = bloom.NORMALS_MACRO[region_code]
    grows = peak_index(normal, **MODEL[macro]) <= (date(span[1].year, *LATEST_NORMAL_PEAK[macro]) - first).days
    del normal
    peak = (first - bloom.EPOCH).days + peak_index(tmean, **MODEL[macro])
    drawn = np.isfinite(peak) & grows
    pieces = land.loc[land["raster_val"].isin(LAND[macro]), ["geometry"]]
    middle = pieces.geometry.representative_point()
    pieces = pieces[in_mask(middle.y.to_numpy(), middle.x.to_numpy(), macro)].copy()
    # Simplified multi-part pieces often cross themselves; buffer(0) mends them, as fall foliage's.
    # Some of Australia/New Zealand's are invalid before that (a hole outside its shell, where
    # buffer(0) raises), so they are made valid first.
    pieces["geometry"] = pieces.geometry.simplify(SIMPLIFY, preserve_topology=True).make_valid().buffer(0)
    pieces = pieces[~pieces.is_empty]
    features = []
    if drawn.any() and len(pieces):
        features = bloom._sample(cy[drawn], cx[drawn], {"peak": peak[drawn]}, pieces, {"peak": bloom.PEAK_STEP})
        # _sample fills small holes in the lattice from their neighbours: a cell left out here
        # (too cold, or no peak this year) must not come back with a neighbour's date.
        middle = features.geometry.representative_point()
        cell = (np.rint(middle.y.to_numpy() / bloom.CELL).astype(np.int64) * 100_000
                + np.rint(middle.x.to_numpy() / bloom.CELL).astype(np.int64))
        features = features[~np.isin(cell, cy[~drawn] * 100_000 + cx[~drawn])]
    print(f"{tiles.capitalize()} {region_code}: {int(drawn.sum())} of {len(peak)} cells drawn, "
          f"{len(features)} of {len(pieces)} pieces of bush and woods drawn")
    return {"cells": len(peak), "drawn": int(drawn.sum()),
            "pieces": bloom.publish(features, region_code, tiles, r2_prefix, to_pmtiles, upload, build_mbtiles)}
