import json
from datetime import date, timedelta
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest
from shapely.geometry import Point, box, shape

import bloom
import bluebell
import foliage
import heather
import r2
import superbloom
import wattle


def _normals(t2m, prec=0.0):
    lat, lon = np.meshgrid([33.5, 34.0, 50.0, 50.5], [-116.25, -115.625, 7.5, 8.125], indexing="ij")
    return {"lat": lat.ravel(), "lon": lon.ravel(), "elev": np.full(16, 100.0), "t2m": np.full((16, 12), t2m),
            "prectotcorr": np.full((16, 12), prec)}


def _master(path, first, last, cells, rain=None, elevation=None):
    """Two base points per cell, every day from `first` to `last`; `rain(day)` ->
    (mm, measured) or no rain columns; `elevation`: {cell: metres}, else 100 m."""
    rows = []
    for (lat, lon), t in cells.items():
        for dlat in (0.0, 0.02):
            for d in pd.date_range(first, last):
                row = {"Date": d, "Latitude": lat + dlat, "Longitude": lon,
                       "Elevation (m)": (elevation or {}).get((lat, lon), 100.0),
                       "Temperature (C) Max": t + 4, "Temperature (C) Min": t - 4}
                if rain:
                    row["TotalPrecipitation_mm"], row["Rain Measured"] = rain(d.date(), dlat)
                rows.append(row)
    pd.DataFrame(rows).to_parquet(path, index=False)


@pytest.fixture
def no_local_cutoff(monkeypatch):
    """Wattle builds without the local cutoff: no recorded places, no limit."""
    monkeypatch.setattr(wattle, "recorded", lambda macro: ())
    monkeypatch.setattr(wattle, "local_limit", lambda lat, *a: np.full(len(lat), np.inf))


def _capture():
    uploads, layers = {}, []

    def build_mbtiles(geojson, mbtiles, layer):
        layers.append((json.loads(Path(geojson).read_text()), layer))
        Path(mbtiles).write_bytes(b"tiles")

    def to_pmtiles(mbtiles, pmtiles):
        Path(pmtiles).write_bytes(Path(mbtiles).read_bytes())
        return True

    return uploads, layers, build_mbtiles, to_pmtiles, lambda path, key: uploads.__setitem__(key, path)


# --- bluebell ---------------------------------------------------------------------

def test_bluebell_season_runs_march_to_june():
    assert bluebell.season(date(2027, 3, 1)) == (date(2026, 11, 1), date(2027, 6, 30))
    assert bluebell.season(date(2027, 2, 28)) is None and bluebell.season(date(2027, 7, 1)) is None


def test_bluebell_counts_warmth_from_1_april_only():
    # 10 °C adds 8 a day from 1 April (index 151): 169 is reached on its 22nd day, 22 April.
    t = np.full((2, 242), 10.0)
    t[1, bluebell.START:] = 1.0  # a warm winter, then a spring below the base: no peak
    peak = bluebell.peak_index(t)
    assert peak[0] == bluebell.START + 21 and np.isnan(peak[1])


def test_build_bluebell_end_to_end(tmp_path):
    today = date(2027, 4, 10)
    _master(tmp_path / "m.parquet", date(2026, 11, 1), today + timedelta(days=6), {(50.0, 8.0): 10.0, (50.5, 8.0): 10.0})
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    ground = gpd.GeoDataFrame(geometry=[box(7.9, 49.9, 8.1, 50.1)], crs="EPSG:4326")  # under one cell only
    out = bluebell.build_bluebell(tmp_path / "m.parquet", "ne", "EU/NE", to_pmtiles, upload,
                                  build_mbtiles=build_mbtiles, today=today, normals=_normals(10.0), ground=ground)
    assert set(uploads) == {"EU/NE/ne_bluebell.pmtiles"} and layers[0][1] == "ne_bluebell"
    assert out == {"cells": 2, "drawn": 2, "bands": 1}
    [feature] = layers[0][0]["features"]
    assert feature["properties"] == {"peak": (date(2027, 4, 22) - bloom.EPOCH).days}


def _half_mask(monkeypatch, tmp_path):
    """A plant's range that ends at 8.15 E."""
    path = tmp_path / "mask.npz"
    np.savez_compressed(path, lat0=49.0, lon0=7.15, step=1.0, mask=np.array([[True, False]]))
    asked = []
    monkeypatch.setattr(bloom.r2, "generated", lambda p: asked.append(p.name) or path)
    return asked


def test_on_land_with_zooms_bluebells_fill_the_forecasts_woods_and_fade_at_the_edge_of_their_range(
        tmp_path, monkeypatch):
    asked = _half_mask(monkeypatch, tmp_path)
    today = date(2027, 4, 10)
    _master(tmp_path / "m.parquet", date(2026, 11, 1), today + timedelta(days=6),
            {(49.5, lon): 10.0 for lon in (7.9, 8.0, 8.1, 8.2, 8.3)})
    wood = lambda lon: box(lon - 0.002, 49.499, lon + 0.002, 49.501)
    at = [7.95, 7.97, 8.15, 8.25]
    parts = [gpd.GeoDataFrame({"raster_val": [311, 312, 313, 313], "zoom": 8}, geometry=[wood(x) for x in at],
                              crs="EPSG:4326")]
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    out = bluebell.build_bluebell(tmp_path / "m.parquet", "ne", "EU/NE", to_pmtiles, upload, land=parts,
                                  build_mbtiles=build_mbtiles, today=today, normals=_normals(10.0))
    # Not the coniferous wood, nor the one outside the range; the one at its edge is fainter.
    inside, edge = layers[0][0]["features"]
    assert asked == ["bluebell_mask_EU.npz"] * len(asked) and out == {"cells": 5, "drawn": 5, "bands": 2}
    assert inside["properties"] == {"peak": (date(2027, 4, 22) - bloom.EPOCH).days}
    assert shape(inside["geometry"]) == wood(7.95) and 0 < edge["properties"]["strength"] < 1
    assert inside["tippecanoe"] == {"minzoom": 8, "maxzoom": 8}


def test_build_bluebell_skips_out_of_season(tmp_path):
    def fail(*args):
        raise AssertionError("touched out of season")

    assert bluebell.build_bluebell(tmp_path / "missing.parquet", "ne", "EU/NE", fail, fail, build_mbtiles=fail,
                                   today=date(2027, 2, 1)) is None


# --- heather ----------------------------------------------------------------------

def test_heather_season_runs_july_to_september():
    assert heather.season(date(2027, 7, 1)) == (date(2027, 1, 1), date(2027, 10, 31))
    assert heather.season(date(2027, 6, 30)) is None and heather.season(date(2027, 10, 1)) is None


def test_heather_peaks_on_its_normal_date_moved_by_a_quarter_of_the_lead():
    normal = np.full((2, 304), 12.0)
    warm = normal.copy()
    warm[1] += 2.0  # 14 °C instead of 12: the normal sum at 19 August comes 24 days earlier
    peak = heather.peak_index(warm, normal)
    assert peak[0] == heather.NORMAL_PEAK
    lead = (heather.NORMAL_PEAK - heather.START + 1) * 12.0 / 14.0 - (heather.NORMAL_PEAK - heather.START + 1)
    assert np.isclose(peak[1], heather.NORMAL_PEAK + heather.K * np.ceil(lead), atol=heather.K)


def test_build_heather_end_to_end(tmp_path):
    today = date(2027, 8, 1)
    _master(tmp_path / "m.parquet", date(2027, 1, 1), today + timedelta(days=6), {(50.0, 8.0): 12.0})
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    ground = gpd.GeoDataFrame(geometry=[box(7.9, 49.9, 8.1, 50.1)], crs="EPSG:4326")
    heather.build_heather(tmp_path / "m.parquet", "ne", "EU/NE", to_pmtiles, upload, build_mbtiles=build_mbtiles,
                          today=today, normals=_normals(12.0), ground=ground)
    assert set(uploads) == {"EU/NE/ne_heather.pmtiles"} and layers[0][1] == "ne_heather"
    # Observed and normal temperatures alike: the normal date, 19 August.
    [feature] = layers[0][0]["features"]
    assert feature["properties"]["peak"] == (date(2027, 8, 19) - bloom.EPOCH).days


def test_heather_with_zooms_is_drawn_by_the_region_whose_heath_it_is(tmp_path, monkeypatch):
    _half_mask(monkeypatch, tmp_path)
    today = date(2027, 8, 1)
    _master(tmp_path / "m.parquet", date(2027, 1, 1), today + timedelta(days=6), {(49.5, 8.0): 12.0})
    # The last lies on a headland, past the cell of the outermost place but next to it.
    heaths = gpd.GeoDataFrame({"region": ["ne", "se", "se"], "zoom": 8}, crs="EPSG:4326", geometry=[
        box(7.99, 49.49, 8.0, 49.5), box(8.0, 49.5, 8.01, 49.51), box(8.09, 49.5, 8.1, 49.51)])
    monkeypatch.setattr(bloom, "load_ground", lambda stem, region: heaths)
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    heather.build_heather(tmp_path / "m.parquet", "se", "EU/SE", to_pmtiles, upload, build_mbtiles=build_mbtiles,
                          today=today, normals=_normals(12.0))
    features = layers[0][0]["features"]
    assert [shape(f["geometry"]) for f in features] == list(heaths.geometry[1:])
    assert [f["properties"] for f in features] == [{"peak": (date(2027, 8, 19) - bloom.EPOCH).days}] * 2


# --- superbloom -------------------------------------------------------------------

def test_superbloom_season_runs_january_to_may():
    assert superbloom.season(date(2027, 1, 1)) == (date(2026, 10, 1), date(2027, 5, 31))
    assert superbloom.season(date(2026, 12, 31)) is None and superbloom.season(date(2027, 6, 1)) is None


def test_rain_share_sets_the_strength_and_a_missing_day_counts_as_normal():
    normal = np.full((5, 10), 2.0)
    rain = np.array([[np.nan] * 10, [1.0] * 10, [1.3] * 10, [3.2] * 10, [np.nan] * 10])
    normal[4] = 0.0  # no normal: an unknown share, which is no bloom
    ratio = superbloom.rain_ratio(rain, normal, end=9)
    assert np.allclose(ratio[:4], [1.0, 0.5, 0.65, 1.6])
    assert list(superbloom.strength(ratio)) == [2, 0, 1, 3, 0]


def test_peak_waits_for_the_rain():
    normal = np.full((2, 130), 1.0)
    rain = np.full((2, 130), 1.0)
    rain[1, :50] = 0.0  # dry until day 50: 40% of the normal (40 mm) comes on day 89
    start = superbloom.forcing_start(rain, normal, first=10, end=99)
    assert list(start) == [39, 89]  # the wet row reaches 40 mm on day 39, after `first`
    t = np.full((2, 130), 50.0)  # 50 degree-days a day: 840 takes 17 days
    assert list(superbloom.peak_index(t, start)) == [39 + 16, 89 + 16]


def _rain(today):
    """1 mm a day measured, except a glitched point (300 mm) and unmeasured days near today."""
    def rain(day, dlat):
        if day > today - timedelta(days=10):
            return 50.0, False  # WeatherAPI's stored rain: ignored, counts as normal
        return (300.0 if dlat else 1.0), True
    return rain


# Measured 1 mm a day (0.89 scaled) from 1 Oct to 31 Jan, then normals: 108% of a
# 0.8 mm normal, 52% of 3 mm, 166% of 0.45 mm.
@pytest.mark.parametrize("normal_mm, level", [(0.8, 2), (3.0, 0), (0.45, 3)])
def test_build_superbloom_end_to_end(tmp_path, normal_mm, level):
    today = date(2027, 2, 10)
    _master(tmp_path / "m.parquet", date(2026, 10, 1), today + timedelta(days=6), {(33.5, -116.0): 15.0},
            rain=_rain(today))
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    ground = gpd.GeoDataFrame(geometry=[box(-116.1, 33.4, -115.9, 33.6)], crs="EPSG:4326")
    out = superbloom.build_superbloom(tmp_path / "m.parquet", "usw", "USA/USW", to_pmtiles, upload,
                                      build_mbtiles=build_mbtiles, today=today,
                                      normals=_normals(15.0, prec=normal_mm), ground=ground)
    assert set(uploads) == {"USA/USW/usw_superbloom.pmtiles"} and layers[0][1] == "usw_superbloom"
    [feature] = layers[0][0]["features"]
    assert feature["properties"]["level"] == level
    # From 15 January: 33 observed days at 15 °C + TEMP_OFFSET to 16 February, then
    # normals at 15 °C reach 840 on 9 March. A dry winter's "no bloom" is dated by
    # warmth alone, the same day.
    assert feature["properties"]["peak"] == (date(2027, 3, 9) - bloom.EPOCH).days
    assert out["drawn"] == 1


def test_build_superbloom_does_not_fill_a_cell_it_leaves_out(tmp_path):
    # Desert over nine cells. The middle one, a peak at 3,000 m below freezing, has no
    # bloom by 31 May: it stays blank, though the lattice fills such a hole from its neighbours.
    today = date(2027, 2, 10)
    cells = {(round(33.5 + dy, 1), round(-116.0 + dx, 1)): 15.0 for dy in (-0.1, 0.0, 0.1) for dx in (-0.1, 0.0, 0.1)}
    cells[(33.5, -116.0)] = -5.0
    _master(tmp_path / "m.parquet", date(2026, 10, 1), today + timedelta(days=6), cells, rain=_rain(today),
            elevation={(33.5, -116.0): 3000.0})
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    out = superbloom.build_superbloom(tmp_path / "m.parquet", "usw", "USA/USW", to_pmtiles, upload,
                                      build_mbtiles=build_mbtiles, today=today, normals=_normals(15.0, prec=0.8),
                                      ground=gpd.GeoDataFrame(geometry=[box(-116.14, 33.36, -115.86, 33.64)],
                                                              crs="EPSG:4326"))
    drawn = gpd.GeoDataFrame.from_features(layers[0][0]["features"]).union_all()
    assert out["drawn"] == 8
    assert drawn.contains(Point(-115.9, 33.5)) and not drawn.contains(Point(-116.0, 33.5))


def test_superbloom_refuses_a_master_without_measured_rain(tmp_path):
    today = date(2027, 2, 10)
    _master(tmp_path / "m.parquet", date(2026, 10, 1), today, {(33.5, -116.0): 15.0})
    with pytest.raises(ValueError, match="Rain Measured"):
        superbloom.build_superbloom(tmp_path / "m.parquet", "usw", "USA/USW", None, None, today=today,
                                    normals=_normals(15.0, prec=1.0), ground=gpd.GeoDataFrame(geometry=[]))


def test_bands_blend_between_cells_and_end_halfway_to_an_empty_one():
    # Two neighbouring cells peaking 10 days apart: the days in between are drawn
    # between them, and the drawn area stops halfway to the cells around, corners cut.
    ground = gpd.GeoDataFrame(geometry=[box(7.0, 49.0, 9.0, 51.0)], crs="EPSG:4326")
    out = bloom._bands(np.array([500, 500]), np.array([80, 81]), {"peak": np.array([100.0, 110.0])}, ground)
    assert sorted(out.peak) == [100, 102, 104, 106, 108, 110]
    assert np.allclose(out.total_bounds, [7.95, 49.95, 8.15, 50.05])
    assert out.area.sum() < 0.2 * 0.1


def test_bands_fill_a_hole_in_the_lattice_but_not_past_its_edge():
    # A 5 x 5 block of cells without its centre (no base points there): the hole is
    # drawn from its neighbours, while the block's outer edge stays where it was.
    ground = gpd.GeoDataFrame(geometry=[box(7.0, 49.0, 9.0, 51.0)], crs="EPSG:4326")
    cy, cx = np.meshgrid(np.arange(498, 503), np.arange(78, 83), indexing="ij")
    keep = ~((cy == 500) & (cx == 80))
    out = bloom._bands(cy[keep], cx[keep], {"peak": np.full(keep.sum(), 100.0)}, ground)
    assert out.contains(gpd.points_from_xy([8.0], [50.0])[0]).any()
    assert np.allclose(out.total_bounds, [7.75, 49.75, 8.25, 50.25])
    # The centre left out on purpose (outside the climate, no peak) is not filled: the drawn
    # area ends halfway to it, as at the block's edge.
    out = bloom._bands(cy[keep], cx[keep], {"peak": np.full(keep.sum(), 100.0)}, ground,
                       empty=(np.array([500]), np.array([80])))
    drawn = out.union_all()
    assert not drawn.contains(Point(8.0, 50.0))
    assert drawn.contains(Point(7.955, 49.955)) and drawn.contains(Point(8.045, 50.045))  # its corners, as at an edge
    assert np.allclose(out.total_bounds, [7.75, 49.75, 8.25, 50.25])


# --- fall foliage -----------------------------------------------------------------

def test_foliage_season_runs_september_to_december():
    assert foliage.season(date(2026, 9, 1)) == (date(2026, 7, 1), date(2026, 12, 31))
    assert foliage.season(date(2026, 12, 31)) == (date(2026, 7, 1), date(2026, 12, 31))
    assert foliage.season(date(2026, 8, 31)) is None and foliage.season(date(2027, 1, 1)) is None


def test_foliage_counts_cooling_from_15_august_with_a_requirement_per_row():
    # 13 °C adds 20 a day from 15 August (index 45): 1,031 is reached on its 52nd day
    # (5 October), the aspens' 897 on its 45th.
    t = np.full((2, 184), 13.0)
    peak = foliage.peak_index(t, np.array([foliage.REQUIREMENT, foliage.ASPEN_REQUIREMENT]))
    assert list(peak) == [foliage.START + 51, foliage.START + 44]
    t[0, : foliage.START] = -20.0  # cold before 15 August does not count
    assert foliage.peak_index(t)[0] == foliage.START + 51


def test_foliage_requirement_by_place():
    lon = np.array([-80.0, -105.0, -105.0, -120.0, -120.0])
    elev = np.array([2000.0, 2500.0, 800.0, 300.0, np.nan])
    assert list(foliage.requirement_of(lon, elev)) == [
        foliage.REQUIREMENT, foliage.ASPEN_REQUIREMENT, foliage.REQUIREMENT,
        foliage.PACIFIC_REQUIREMENT, foliage.PACIFIC_REQUIREMENT]


def test_foliage_europe_requirement_and_larch(monkeypatch):
    assert list(foliage.eu_requirement_of([50.0, 65.0])) == [foliage.EU_REQUIREMENT, foliage.BOREAL_REQUIREMENT]
    # No line on the map: from 57 to 61 N the requirement moves evenly from the temperate to the boreal one.
    lo, hi = foliage.BOREAL_RAMP
    ramp = foliage.eu_requirement_of([lo, (lo + hi) / 2, hi])
    assert list(ramp) == [foliage.EU_REQUIREMENT, (foliage.EU_REQUIREMENT + foliage.BOREAL_REQUIREMENT) / 2,
                          foliage.BOREAL_REQUIREMENT]
    steps = np.abs(np.diff(foliage.eu_requirement_of(np.arange(55.0, 63.0, 0.1))))
    assert steps.max() < 20.0  # °C·days per 0.1° cell: under a day's cooling
    mask = np.zeros((10, 10), bool)
    mask[2, 3] = True  # one larch cell: 52-53 N, 3-4 E
    monkeypatch.setattr(foliage, "larch_mask", lambda: (50.0, 0.0, 1.0, mask))
    # A larch cell at any height; the Alps from 1,300 m only; elsewhere no.
    assert list(foliage.is_larch([52.5, 46.5, 46.5, 55.0], [3.5, 9.8, 9.8, 5.0],
                                 [0.0, 1800.0, 900.0, 1800.0])) == [True, True, False, False]
    assert foliage.larch_mask is not None and np.load(r2.generated(bloom._BACKEND / "generated" / "larch_mask_EU.npz"))["mask"].any()


def test_build_foliage_in_europe_colours_broadleaf_woods_on_its_requirement(tmp_path):
    today = date(2026, 10, 1)
    _master(tmp_path / "m.parquet", date(2026, 7, 1), today + timedelta(days=6), {(50.0, 8.0): 13.0})
    land = gpd.GeoDataFrame({"raster_val": [311, 322, 312]},
                            geometry=[box(7.96, 49.96, 8.04, 50.04), box(7.96, 50.0, 8.04, 50.04),
                                      box(7.96, 49.96, 8.0, 50.0)], crs="EPSG:4326")
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    out = foliage.build_foliage(tmp_path / "m.parquet", "ne", "EU/NE", to_pmtiles, upload, land=land,
                                build_mbtiles=build_mbtiles, today=today, normals=_normals(13.0))
    assert set(uploads) == {"EU/NE/ne_foliage.pmtiles"}
    # The broadleaf wood only: heath is no wood, and a lowland conifer wood off the larch
    # cells is not larch. 13 °C adds 20 a day from 15 August: 1,539 on 30 October.
    [feature] = layers[0][0]["features"]
    assert feature["properties"] == {"peak": (date(2026, 10, 30) - bloom.EPOCH).days} and out["pieces"] == 1


def test_sample_colours_each_piece_by_the_forecast_at_its_middle():
    pieces = gpd.GeoDataFrame(geometry=[box(7.99, 49.99, 8.01, 50.01), box(8.09, 49.99, 8.11, 50.01),
                                        box(20.0, 60.0, 20.1, 60.1)], crs="EPSG:4326")
    out = bloom._sample(np.array([500, 500]), np.array([80, 81]), {"peak": np.array([100.0, 110.0])}, pieces)
    assert list(out.peak) == [100, 110]  # each cell's own value; the piece far from any cell is dropped


def test_on_woods_with_zooms_foliage_keeps_the_outlines_and_fades_towards_a_cell_left_out(tmp_path):
    # Three cells peak on 30 October, but in a normal year the third, far lower, only after 30 November.
    today = date(2026, 12, 24)
    _master(tmp_path / "m.parquet", date(2026, 7, 1), today + timedelta(days=6),
            {(50.0, 8.0): 13.0, (50.0, 8.1): 13.0, (50.0, 8.2): 13.0}, elevation={(50.0, 8.2): -1000.0})
    wood = lambda lon: box(lon - 0.002, 50.009, lon + 0.002, 50.011)
    parts = [gpd.GeoDataFrame({"raster_val": [311] * len(at), "zoom": zoom}, geometry=[wood(x) for x in at],
                              crs="EPSG:4326") for at, zoom in (((8.01, 8.135), (8, 8)), ((8.21, 8.03), (8, 3)))]
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    out = foliage.build_foliage(tmp_path / "m.parquet", "se", "EU/SE", to_pmtiles, upload, land=parts,
                                build_mbtiles=build_mbtiles, today=today, normals=_normals(13.0))
    whole, edge, far = layers[0][0]["features"]     # the wood at 8.21 is not drawn
    assert out["pieces"] == 3 and shape(whole["geometry"]) == wood(8.01)
    assert whole["properties"] == {"peak": (date(2026, 10, 30) - bloom.EPOCH).days}
    assert edge["properties"]["strength"] == 0.6 and edge["geometry"]["coordinates"][0][0][0] > 8.1
    assert [f["tippecanoe"] for f in (whole, far)] == [{"minzoom": 8, "maxzoom": 8}, {"minzoom": 0, "maxzoom": 3}]


def test_build_foliage_colours_the_woods_only(tmp_path):
    today = date(2026, 10, 1)
    _master(tmp_path / "m.parquet", date(2026, 7, 1), today + timedelta(days=6),
            {(40.0, -80.0): 13.0, (40.0, -105.0): 13.0})
    land = gpd.GeoDataFrame({"raster_val": [41, 42, 43]},
                            geometry=[box(-80.04, 39.96, -79.96, 40.04), box(-80.04, 40.0, -79.96, 40.04),
                                      box(-105.04, 39.96, -104.96, 40.04)], crs="EPSG:4326")
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    normals = _normals(13.0)
    normals["lat"], normals["lon"] = np.repeat([39.5, 40.0, 40.5, 41.0], 4), np.tile([-105.0, -104.375, -80.0, -79.375], 4)
    out = foliage.build_foliage(tmp_path / "m.parquet", "use", "USA/USE", to_pmtiles, upload, land=land,
                                build_mbtiles=build_mbtiles, today=today, normals=normals)
    assert set(uploads) == {"USA/USE/use_foliage.pmtiles"} and layers[0][1] == "use_foliage"
    # The deciduous and mixed pieces, not the evergreen one. The western one lies at 100 m
    # in the interior, which keeps the eastern requirement: both peak on 5 October.
    peaks = [f["properties"]["peak"] for f in layers[0][0]["features"]]
    assert peaks == [(date(2026, 10, 5) - bloom.EPOCH).days] * 2 and out["pieces"] == 2
    assert foliage.build_foliage(tmp_path / "m.parquet", "use", "USA/USE", to_pmtiles, upload, today=today) is None


def test_build_foliage_does_not_fill_a_cell_it_leaves_out(tmp_path):
    # Eight cells peak on 30 October; the middle one, warm all autumn, has no peak. Its wood is
    # not coloured, though the lattice fills such a hole from its neighbours.
    today = date(2026, 12, 24)
    cells = {(round(50.0 + dy, 1), round(8.0 + dx, 1)): 13.0 for dy in (-0.1, 0.0, 0.1) for dx in (-0.1, 0.0, 0.1)}
    cells[(50.0, 8.0)] = 30.0
    _master(tmp_path / "m.parquet", date(2026, 7, 1), today + timedelta(days=6), cells)
    land = gpd.GeoDataFrame({"raster_val": [311, 311]}, geometry=[box(7.96, 49.96, 8.04, 50.04),
                                                                  box(8.06, 49.96, 8.14, 50.04)], crs="EPSG:4326")
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    out = foliage.build_foliage(tmp_path / "m.parquet", "se", "EU/SE", to_pmtiles, upload, land=land,
                                build_mbtiles=build_mbtiles, today=today, normals=_normals(13.0))
    assert out["drawn"] == 8 and out["pieces"] == 1
    [feature] = layers[0][0]["features"]
    assert feature["geometry"]["coordinates"][0][0][0] > 8.05  # the eastern wood, in a cell that peaks
    assert feature["properties"]["peak"] == (date(2026, 10, 30) - bloom.EPOCH).days


def test_foliage_southern_season_runs_march_to_june():
    assert foliage.season_south(date(2027, 3, 1)) == (date(2027, 1, 1), date(2027, 6, 30))
    assert foliage.season_south(date(2027, 6, 30)) == (date(2027, 1, 1), date(2027, 6, 30))
    assert foliage.season_south(date(2027, 2, 28)) is None and foliage.season_south(date(2027, 7, 1)) is None
    (_, north, north_season, _), (_, south, south_season, _) = [s for s in bloom._spectacles() if s[0] == "foliage"]
    assert "anz" not in north and south == {"anz"} and south_season is foliage.season_south
    assert north_season(date(2027, 4, 1)) is None
    ground = np.load(r2.generated(bloom._BACKEND / "generated" / "foliage_ground_ANZ.npz"))
    assert ground["colour"].any() and ground["fagus"].any()


def _anz_ground(tmp_path, monkeypatch, towns=(), trees=None):
    """Whole-degree ground cells from 40 S, 140 E: the colour trees recorded at 37-38 S, 144-146 E,
    the beech at 145-147 E; `towns`; and the trees' height by lattice cell, {(cy, cx): metres}."""
    colour, fagus = np.zeros((4, 10), bool), np.zeros((4, 10), bool)
    colour[2, 4:6], fagus[2, 5:7] = True, True
    trees = trees or {(0, 0): 0.0}  # none in reach
    np.savez_compressed(tmp_path / "foliage_ground_ANZ.npz", lat0=-40.0, lon0=140.0, step=1.0, colour=colour,
                        fagus=fagus, cells=np.array([cy * 100_000 + cx for cy, cx in trees], np.int64),
                        tree_elev=np.array(list(trees.values())))
    gpd.GeoDataFrame(geometry=list(towns), crs="EPSG:4326").to_parquet(tmp_path / "foliage_towns_ANZ.parquet")
    monkeypatch.setattr(foliage.r2, "generated", lambda p: tmp_path / Path(p).name)


def _pieces(*cells):
    """Small side-by-side pieces in the weather cell at (-37.5, lon), one per land class."""
    rasters, shapes = [], []
    for lon, classes in cells:
        for dx, raster in zip((-0.04, -0.01, 0.02), classes):
            rasters.append(raster)
            shapes.append(box(lon + dx, -37.52, lon + dx + 0.02, -37.48))
    return gpd.GeoDataFrame({"raster_val": rasters}, geometry=shapes, crs="EPSG:4326")


def test_build_foliage_in_australia_colours_the_planted_trees_and_the_beech(tmp_path, monkeypatch):
    _anz_ground(tmp_path, monkeypatch, towns=[box(144.46, -37.47, 144.5, -37.45)])
    today = date(2027, 4, 15)
    _master(tmp_path / "m.parquet", date(2027, 1, 1), today + timedelta(days=6),
            {(-37.5, 144.5): 13.0, (-37.5, 145.5): 13.0, (-37.5, 146.5): 13.0})
    # Where the colour trees are recorded: trees outside native forest and parkland, not native
    # forest, and the town (last, as a band). Where both are: the beech's. Where the beech alone
    # is: native forest, not parkland.
    land = _pieces((144.5, (612, 611, 632)), (145.5, (612, 621)), (146.5, (611, 632)))
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    out = foliage.build_foliage(tmp_path / "m.parquet", "anz", "ANZ", to_pmtiles, upload, land=land,
                                build_mbtiles=build_mbtiles, today=today, normals=_normals(13.0))
    assert set(uploads) == {"ANZ/anz_foliage.pmtiles"} and layers[0][1] == "anz_foliage"
    # 13 °C adds 20 a day from 15 February: the planted trees' 1,373 on 24 April, the beech's 1,784 on 15 May.
    planted, beech = (date(2027, 4, 24) - bloom.EPOCH).days, (date(2027, 5, 15) - bloom.EPOCH).days
    features = layers[0][0]["features"]
    assert [f["properties"] for f in features] == [{"peak": d} for d in (planted, planted, beech, beech, planted)]
    assert out == {"cells": 3, "drawn": 3, "pieces": 5}
    assert foliage.build_foliage(tmp_path / "m.parquet", "anz", "ANZ", to_pmtiles, upload, land=land,
                                 today=date(2027, 7, 1)) is None


def test_on_woods_with_zooms_australia_keeps_their_zoom_and_shows_the_towns_at_every_zoom(tmp_path, monkeypatch):
    _anz_ground(tmp_path, monkeypatch, towns=[box(144.46, -37.47, 144.5, -37.45)])
    today = date(2027, 4, 15)
    _master(tmp_path / "m.parquet", date(2027, 1, 1), today + timedelta(days=6), {(-37.5, 144.5): 13.0})
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    foliage.build_foliage(tmp_path / "m.parquet", "anz", "ANZ", to_pmtiles, upload,
                          land=[_pieces((144.5, (612, 611))).assign(zoom=8)], build_mbtiles=build_mbtiles,
                          today=today, normals=_normals(13.0))
    tree, town = layers[0][0]["features"]
    assert tree["tippecanoe"] == {"minzoom": 8, "maxzoom": 8} and "tippecanoe" not in town
    assert tree["properties"]["peak"] == town["properties"]["peak"] == (date(2027, 4, 24) - bloom.EPOCH).days


def test_build_foliage_in_australia_reads_the_planted_trees_at_their_own_height(tmp_path, monkeypatch):
    # The cell's base points stand at 500 m, its colour trees at 100 m: 2.6 °C warmer than the
    # cell's 13 °C, 17.4 a day, 1,373 on 4 May instead of 24 April.
    _anz_ground(tmp_path, monkeypatch, trees={(-375, 1445): 100.0})
    today = date(2027, 6, 20)
    _master(tmp_path / "m.parquet", date(2027, 1, 1), today + timedelta(days=6), {(-37.5, 144.5): 13.0},
            elevation={(-37.5, 144.5): 500.0})
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    foliage.build_foliage(tmp_path / "m.parquet", "anz", "ANZ", to_pmtiles, upload, land=_pieces((144.5, (612,))),
                          build_mbtiles=build_mbtiles, today=today, normals=_normals(13.0))
    assert [f["properties"]["peak"] for f in layers[0][0]["features"]] == [(date(2027, 5, 4) - bloom.EPOCH).days]
    assert foliage.tree_elevation([-375, -375], [1445, 1446]).tolist()[0] == 100.0
    assert np.isnan(foliage.tree_elevation([-375], [1446])[0])


# Normals at which a normal year peaks on 7 June (20.8 °C: 12.2 a day) and on the day after.
@pytest.mark.parametrize("t2m, drawn", [(13.0, 1), (20.8, 1), (20.9, 0)])
def test_build_foliage_in_australia_draws_nothing_where_a_normal_year_peaks_after_7_june(tmp_path, monkeypatch,
                                                                                       t2m, drawn):
    _anz_ground(tmp_path, monkeypatch)
    today = date(2027, 4, 15)
    _master(tmp_path / "m.parquet", date(2027, 1, 1), today + timedelta(days=6), {(-37.5, 144.5): 13.0})
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    out = foliage.build_foliage(tmp_path / "m.parquet", "anz", "ANZ", to_pmtiles, upload,
                                land=_pieces((144.5, (612,))), build_mbtiles=build_mbtiles, today=today,
                                normals=_normals(t2m))
    assert (out["drawn"], out["pieces"]) == (drawn, drawn)


def test_every_spectacle_is_registered():
    names = [name for name, *_ in bloom._spectacles()]
    assert names == ["cherry_blossom", "cherry_blossom", "bluebell", "heather", "superbloom", "foliage", "foliage",
                     "wattle", "mimosa"]


def test_cherry_blossom_runs_on_the_southern_year_in_australia_and_new_zealand():
    (_, north, north_season, _), (_, south, south_season, _) = bloom._spectacles()[:2]
    assert "anz" not in north and south == {"anz"}
    assert south_season(date(2026, 9, 1)) == (date(2026, 5, 1), date(2026, 12, 31))
    assert south_season(date(2026, 7, 31)) is None and north_season(date(2026, 9, 1)) is None


# --- wattle and mimosa ---------------------------------------------------------------

def test_wattle_and_mimosa_seasons():
    assert wattle.season_south(date(2026, 8, 1)) == (date(2026, 6, 1), date(2026, 10, 31))
    assert wattle.season_south(date(2026, 5, 31)) is None and wattle.season_south(date(2026, 11, 1)) is None
    # Mimosa's winter runs over New Year: December belongs to the next year's bloom.
    assert wattle.season_north(date(2026, 12, 5)) == (date(2026, 12, 1), date(2027, 4, 30))
    assert wattle.season_north(date(2027, 2, 1)) == (date(2026, 12, 1), date(2027, 4, 30))
    assert wattle.season_north(date(2027, 5, 1)) is None and wattle.season_north(date(2026, 11, 30)) is None


def test_wattle_peak_counts_degree_days_once_the_autumn_has_cooled():
    # Degree-days above 0 °C to 16, counted from the third day below 16 °C since day 2.
    m = dict(start=2, below=16.0, days=3, base=0.0, forcing=16.0)
    t = np.full((3, 30), 8.0)
    t[1, :10] = 20.0  # a warm autumn: its cool days start on day 10
    t[2] = 20.0  # never cool: no peak
    # Days 2, 3 and 4 are cool: the count starts on day 4 (8) and reaches 16 on day 5. The warm
    # autumn's starts on day 12 and peaks on day 13.
    peak = wattle.peak_index(t, **m)
    assert peak[:2].tolist() == [5.0, 13.0] and np.isnan(peak[2])
    # Without a count of cool days the degree-days run from the start: 8 on day 2, 16 on day 3.
    assert wattle.peak_index(t[:1], start=2, base=0.0, forcing=16.0).tolist() == [3.0]


@pytest.mark.usefixtures("no_local_cutoff")
def test_build_wattle_forecasts_the_masked_bush_from_the_weather(tmp_path, monkeypatch):
    # Bush (611) inside the mask is drawn; grassland (631) and bush outside the mask are not.
    monkeypatch.setattr(wattle, "in_mask", lambda lat, lon, macro: np.asarray(lon) < 145.0)
    today = date(2026, 7, 15)
    _master(tmp_path / "m.parquet", date(2026, 1, 1), today + timedelta(days=6),
            {(-38.0, 144.0): 11.0, (-38.0, 146.0): 11.0})
    land = gpd.GeoDataFrame({"raster_val": [611, 631, 611]},
                            geometry=[box(143.96, -38.04, 144.04, -37.96), box(144.0, -38.04, 144.04, -37.96),
                                      box(145.96, -38.04, 146.04, -37.96)], crs="EPSG:4326")
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    out = wattle.build_wattle(tmp_path / "m.parquet", "anz", "ANZ", to_pmtiles, upload, land=land,
                              build_mbtiles=build_mbtiles, today=today, normals=_normals(11.0))
    assert set(uploads) == {"ANZ/anz_wattle.pmtiles"} and layers[0][1] == "anz_wattle"
    # At 11 °C the 425 °C·days counted from 1 July are reached on the 39th day, 8 August.
    assert [f["properties"]["peak"] for f in layers[0][0]["features"]] == [(date(2026, 8, 8) - bloom.EPOCH).days]
    # The bush at 146 E has its own weather cell and a peak, but lies outside the mask.
    assert out == {"cells": 2, "drawn": 2, "pieces": 1}
    # The same tree in the north is mimosa: its series starts on 1 October before the winter, and
    # a warmer winter peaks earlier. At 9 °C the 40th cool day since 1 November is 10 December;
    # 17 days at 9 °C to 26 December, then the normals' 10 °C, reach 562 on 5 February.
    land_eu = gpd.GeoDataFrame({"raster_val": [323, 323]}, geometry=[box(7.96, 49.96, 8.04, 50.04),
                                                                     box(8.06, 49.96, 8.14, 50.04)], crs="EPSG:4326")
    monkeypatch.setattr(wattle, "in_mask", lambda lat, lon, macro: np.ones(len(lat), bool))
    today = date(2026, 12, 20)
    _master(tmp_path / "eu.parquet", date(2026, 10, 1), today + timedelta(days=6), {(50.0, 8.0): 9.0, (50.0, 8.1): 12.0})
    wattle.build_wattle(tmp_path / "eu.parquet", "se", "EU/SE", to_pmtiles, upload, land=land_eu,
                        build_mbtiles=build_mbtiles, today=today, normals=_normals(10.0))
    assert "EU/SE/se_mimosa.pmtiles" in uploads
    cold, warm = [f["properties"]["peak"] for f in layers[1][0]["features"]]
    assert cold == (date(2027, 2, 5) - bloom.EPOCH).days and warm < cold
    assert wattle.build_wattle(tmp_path / "m.parquet", "anz", "ANZ", to_pmtiles, upload, land=land,
                               today=date(2026, 12, 1)) is None


# Normals at which a normal year peaks on LATEST_NORMAL_PEAK's day (15 April, in the south
# 15 October) and on the day after.
@pytest.mark.parametrize("region, prefix, tiles, first, today, lat, lon, raster, on_the_day, day_after", [
    ("se", "EU/SE", "mimosa", date(2026, 10, 1), date(2027, 3, 1), 50.0, 8.0, 323, 4.44, 4.40),
    ("usw", "USA/USW", "mimosa", date(2026, 10, 1), date(2027, 3, 1), 34.0, -116.0, 41, 3.87, 3.83),
    ("anz", "ANZ", "wattle", date(2027, 1, 1), date(2027, 8, 1), -38.0, 144.0, 611, 3.99, 3.95)])
@pytest.mark.usefixtures("no_local_cutoff")
def test_build_wattle_draws_nothing_where_a_normal_year_peaks_too_late(tmp_path, monkeypatch, region, prefix, tiles,
                                                                       first, today, lat, lon, raster, on_the_day,
                                                                       day_after):
    # A mild season so far, the same in every run, peaks well inside the season: only the normals
    # differ. Where a normal year peaks after the gate's day the place is too cold to draw.
    monkeypatch.setattr(wattle, "in_mask", lambda lat, lon, macro: np.ones(len(lat), bool))
    _master(tmp_path / "m.parquet", first, today + timedelta(days=6), {(lat, lon): 12.0})
    land = gpd.GeoDataFrame({"raster_val": [raster]}, geometry=[box(lon - 0.04, lat - 0.04, lon + 0.04, lat + 0.04)],
                            crs="EPSG:4326")
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    for t2m, drawn in ((10.0, 1), (on_the_day, 1), (day_after, 0)):
        out = wattle.build_wattle(tmp_path / "m.parquet", region, prefix, to_pmtiles, upload, land=land,
                                  build_mbtiles=build_mbtiles, today=today, normals=_normals(t2m))
        assert (out["drawn"], out["pieces"]) == (drawn, drawn)
    assert set(uploads) == {f"{prefix}/{region}_{tiles}.pmtiles"}


# Eight cells peak; the middle one is left out. In Europe it is warm all winter, never counts its
# cool days and has no peak. In Australia it lies 2,500 m up: it peaks this year, but a normal
# year there never does. Its piece (off the cell's centre in Australia) is not drawn, though the
# lattice fills such a hole from its neighbours.
@pytest.mark.parametrize("region, prefix, raster, first, today, lat, lon, middle", [
    ("se", "EU/SE", 323, date(2026, 10, 1), date(2027, 4, 24), 50.0, 8.0,
     dict(t=20.0, elevation=100.0, piece=(-0.04, 0.04))),
    ("anz", "ANZ", 611, date(2027, 1, 1), date(2027, 10, 24), -38.0, 144.0,
     dict(t=12.0, elevation=2500.0, piece=(-0.04, 0.0)))])
@pytest.mark.usefixtures("no_local_cutoff")
def test_build_wattle_does_not_fill_a_cell_it_leaves_out(tmp_path, monkeypatch, region, prefix, raster, first, today,
                                                         lat, lon, middle):
    monkeypatch.setattr(wattle, "in_mask", lambda lat, lon, macro: np.ones(len(lat), bool))
    cells = {(round(lat + dy, 1), round(lon + dx, 1)): 12.0 for dy in (-0.1, 0.0, 0.1) for dx in (-0.1, 0.0, 0.1)}
    cells[(lat, lon)] = middle["t"]
    _master(tmp_path / "m.parquet", first, today + timedelta(days=6), cells, elevation={(lat, lon): middle["elevation"]})
    lo, hi = middle["piece"]
    land = gpd.GeoDataFrame({"raster_val": [raster, raster]},
                            geometry=[box(lon + lo, lat + lo, lon + hi, lat + hi),
                                      box(lon + 0.06, lat - 0.04, lon + 0.14, lat + 0.04)], crs="EPSG:4326")
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    out = wattle.build_wattle(tmp_path / "m.parquet", region, prefix, to_pmtiles, upload, land=land,
                              build_mbtiles=build_mbtiles, today=today, normals=_normals(10.0))
    assert out["drawn"] == 8 and out["pieces"] == 1
    [feature] = layers[0][0]["features"]
    assert feature["geometry"]["coordinates"][0][0][0] > lon + 0.05  # the eastern piece, in a cell that peaks


@pytest.mark.usefixtures("no_local_cutoff")
def test_build_wattle_mends_invalid_pieces_whole(tmp_path, monkeypatch):
    from shapely.geometry import Polygon

    # A self-crossing bowtie: buffer(0) alone keeps one of its two triangles.
    bowtie = Polygon([(143.96, -38.04), (144.04, -37.96), (144.04, -38.04), (143.96, -37.96)])
    monkeypatch.setattr(wattle, "in_mask", lambda lat, lon, macro: np.ones(len(lat), bool))
    _master(tmp_path / "m.parquet", date(2026, 1, 1), date(2026, 8, 7), {(-38.0, 144.0): 11.0})
    land = gpd.GeoDataFrame({"raster_val": [611]}, geometry=[bowtie], crs="EPSG:4326")
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    wattle.build_wattle(tmp_path / "m.parquet", "anz", "ANZ", to_pmtiles, upload, land=land,
                        build_mbtiles=build_mbtiles, today=date(2026, 8, 1), normals=_normals(11.0))
    drawn = gpd.GeoDataFrame.from_features(layers[0][0]["features"])
    assert drawn.geometry.is_valid.all() and drawn.area.sum() == pytest.approx(0.0032)  # both triangles


def test_wattle_mask_lookup(monkeypatch, tmp_path):
    path = tmp_path / "wattle_mask_ANZ.npz"
    np.savez_compressed(path, lat0=-40.0, lon0=140.0, step=1.0, mask=np.array([[True, False], [False, True]]),
                        recorded=np.array([[False, True], [False, False]]))
    monkeypatch.setattr(wattle.r2, "generated", lambda p: path)
    assert wattle.in_mask([-39.5, -39.5, -38.5, -45.0], [140.5, 141.5, 141.5, 140.5], "ANZ").tolist() == [
        True, False, True, False]
    lat, lon = wattle.recorded("ANZ")  # the middle of the one recorded cell
    assert lat.tolist() == [-39.5] and lon.tolist() == [141.5]


def test_local_limit_is_the_latest_recorded_place_within_reach():
    # Place A (50.05, 8.05) sits between four cells and takes the earliest peak among them, the
    # empty one left out: 100. Place B (50.05, 8.95) has one cell around it: 140. The cell at 8.5
    # lies within 50 km of both and takes the later; 52 N has no place within reach.
    lat = np.array([50.0, 50.0, 50.1, 50.1, 50.0, 50.0, 52.0])
    lon = np.array([8.0, 8.1, 8.0, 8.1, 8.5, 8.9, 8.0])
    peak = np.array([100.0, 110.0, 120.0, np.nan, 300.0, 140.0, 50.0])
    limit = wattle.local_limit(lat, lon, peak, np.array([50.05, 50.05]), np.array([8.05, 8.95]))
    assert limit[:6].tolist() == [100.0, 100.0, 100.0, 100.0, 140.0, 140.0] and np.isnan(limit[6])


def test_build_wattle_drops_a_hill_far_colder_than_where_it_is_recorded(tmp_path, monkeypatch):
    # The same mild winter at 100 m and at 900 m: by the normals the hill peaks in early April,
    # inside the gate but weeks after the lowland where the bush is recorded. Recorded only far
    # away, the hill keeps the gate alone.
    monkeypatch.setattr(wattle, "in_mask", lambda lat, lon, macro: np.ones(len(lat), bool))
    today = date(2027, 3, 1)
    _master(tmp_path / "m.parquet", date(2026, 10, 1), today + timedelta(days=6), {(50.0, 8.0): 12.0, (50.0, 8.2): 12.0},
            elevation={(50.0, 8.2): 900.0})
    land = gpd.GeoDataFrame({"raster_val": [323, 323]}, geometry=[box(7.96, 49.96, 8.04, 50.04),
                                                                 box(8.16, 49.96, 8.24, 50.04)], crs="EPSG:4326")
    uploads, layers, build_mbtiles, to_pmtiles, upload = _capture()
    for place, drawn in (((49.95, 7.95), 1), ((45.05, 8.05), 2)):
        monkeypatch.setattr(wattle, "recorded", lambda macro, p=place: (np.array([p[0]]), np.array([p[1]])))
        out = wattle.build_wattle(tmp_path / "m.parquet", "se", "EU/SE", to_pmtiles, upload, land=land,
                                  build_mbtiles=build_mbtiles, today=today, normals=_normals(10.0))
        assert (out["drawn"], out["pieces"]) == (drawn, drawn)
    assert [f["geometry"]["coordinates"][0][0][0] < 8.1 for f in layers[0][0]["features"]] == [True]

