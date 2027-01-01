"""The nightly map's own steps, on small files (backend/maplayer.py)."""
import io
import json
import os
import sys

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest
from shapely.geometry import MultiPolygon, box

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
import maplayer

TODAY = pd.Timestamp("2026-12-29")
SPECIES = ["porcini", "morel"]
COLUMNS = ["porcini_score", "morel_score"]


def _day(offset, lat, lon, porcini, morel=0.0):
    return {"Date": TODAY + pd.Timedelta(days=offset), "Latitude": lat, "Longitude": lon, "porcini_score": porcini,
            "morel_score": morel, "Rain": 1.0}


def test_load_weather_reads_the_last_week_onwards(tmp_path):
    path = tmp_path / "m.parquet"
    pd.DataFrame([_day(d, 45.0, 7.0, 5.0) for d in range(-30, 7)]).to_parquet(path, row_group_size=5)
    df = maplayer.load_weather(str(path), TODAY)
    assert list(df.columns) == ["Date", "Latitude", "Longitude", *COLUMNS]
    assert df["Date"].min() == TODAY - pd.Timedelta(days=7) and df["Date"].max() == TODAY + pd.Timedelta(days=6)
    # A file that stopped ten days ago: its own last week.
    df = maplayer.load_weather(str(path), TODAY + pd.Timedelta(days=16))
    assert df["Date"].min() == TODAY - pd.Timedelta(days=1)


def test_forecast_ends_go_by_each_places_own_last_day():
    nordic = [_day(d, 60.0, 10.0, float(d)) for d in range(7)]
    british = [_day(d, 52.0, -1.0, 2.0 + d) for d in range(6)]      # its window ends a day earlier
    df = pd.DataFrame([_day(-1, 60.0, 10.0, 9.0), *nordic, *british])
    places = maplayer.today_places(df, TODAY)
    assert places["Latitude"].tolist() == [52.0, 60.0] and places["porcini_score"].tolist() == [2.0, 0.0]
    first, last = maplayer.forecast_ends(df, places, ["porcini_score", "not_there_score"], TODAY)
    assert first[:, 0].tolist() == [2.0, 0.0] and last[:, 0].tolist() == [7.0, 6.0]
    assert np.isnan(first[:, 1]).all()


def _land(path, rows):
    """A land file as the nightly one: one land cover and one multi-part outline a row."""
    gpd.GeoDataFrame({"raster_val": [r for r, _ in rows]}, geometry=[MultiPolygon([g]) for _, g in rows],
                     crs="EPSG:4326").to_file(path, driver="GPKG")
    return str(path)


@pytest.fixture
def places():
    lat, lon = np.meshgrid([44.95, 45.0, 45.05], [6.95, 7.0, 7.05], indexing="ij")
    return pd.DataFrame({"Latitude": lat.ravel(), "Longitude": lon.ravel()})


def test_write_map_keeps_the_pieces_a_species_reaches(tmp_path, places, monkeypatch):
    monkeypatch.setattr(maplayer, "BATCH", 2)
    wood, heath, town = 311, 322, 111
    middle = box(6.99, 44.99, 7.01, 45.01)
    path = _land(tmp_path / "land.gpkg", [
        (wood, middle),
        (heath, box(6.96, 44.96, 6.98, 44.98)),      # morels only, too low all week
        (wood, middle),                              # the same outline again
        (town, box(7.02, 44.99, 7.04, 45.01)),       # nothing grows there
        (wood, box(9.0, 45.0, 9.02, 45.02)),         # off the places' triangles
        (wood, box(7.02, 45.02, 7.04, 45.04)),
    ])
    scores = np.zeros((len(places), 3, 2))
    scores[:, 0, 0], scores[:, 1, 0], scores[:, 2, 0] = 3.0, 2.0, 5.0      # porcini 3 today, +3 by the last day
    scores[:, 0, 1] = scores[:, 1, 1] = scores[:, 2, 1] = 2.0
    out = io.StringIO()
    maplayer.write_map(out, path, places, scores, SPECIES, [{wood}, {wood, heath}], "EPSG:3035")
    features = json.loads(out.getvalue())["features"]
    assert [f["properties"] for f in features] == [
        {"porcini_score": 3.0, "porcini_score_d6": 6.0, "morel_score": 2.0}] * 2
    corners = set(map(tuple, features[0]["geometry"]["coordinates"][0]))
    assert corners == {(6.99, 44.99), (6.99, 45.01), (7.01, 44.99), (7.01, 45.01)}


def test_land_cover_hands_over_every_piece_once(tmp_path):
    a, b = box(6.99, 44.99, 7.01, 45.01), box(7.02, 44.99, 7.04, 45.01)
    land = maplayer.land_cover(_land(tmp_path / "land.gpkg", [(311, a), (322, b), (311, a)]))
    assert land["raster_val"].tolist() == [311, 322] and land.crs == "EPSG:4326"
    assert land.geometry.iloc[1].equals(b)


def _zoomed(path, rows):
    """A land file with a zoom column (funges-lab, land_shapes.py)."""
    gpd.GeoDataFrame({"raster_val": [r for r, _, _ in rows], "zoom": np.array([z for _, z, _ in rows], np.int16)},
                     geometry=[MultiPolygon([g]) for _, _, g in rows], crs="EPSG:4326").to_file(path, driver="GPKG")
    return str(path)


def test_zoomed_pieces_blend_close_up_and_average_far_out(tmp_path):
    wood, heath = 311, 322
    lat, lon = np.meshgrid([45.01, 45.04, 45.07], [7.51, 7.54, 7.57], indexing="ij")
    places = pd.DataFrame({"Latitude": lat.ravel(), "Longitude": lon.ravel()})
    scores = np.zeros((len(places), 3, 2))
    scores[..., 0] = ((places["Longitude"] - 7.51) / 0.06 * 8).to_numpy()[:, None]      # 0 in the west, 8 in the east
    path = _zoomed(tmp_path / "land.gpkg", [
        (wood, 8, box(7.554, 45.05, 7.556, 45.052)),     # its cell's middle: 77% of the way east
        (wood, 8, box(7.52, 45.05, 7.522, 45.052)),      # too low there
        (heath, 8, box(7.554, 45.06, 7.556, 45.062)),    # not the porcini's land
        (wood, 6, box(7.51, 45.01, 7.52, 45.02)),        # its cell's middle, 7.525: the west counts more, 3.6
        (wood, 3, box(9.7, 45.0, 9.8, 45.1)),            # no place near it
    ])
    out = io.StringIO()
    maplayer.write_zoomed_map(out, path, places, scores + 0.6, SPECIES, [{wood}, {heath}])
    features = json.loads(out.getvalue())["features"]
    assert [(f["tippecanoe"], f["properties"]["porcini_score"]) for f in features] == [
        ({"minzoom": 8, "maxzoom": 8}, 6.8), ({"minzoom": 6, "maxzoom": 6}, 4.2)]
    # The spectacles read the same pieces, as often as there are spectacles.
    land = maplayer.land_cover(path)
    for _ in range(2):
        [part] = land
        assert part["zoom"].tolist() == [8, 8, 8, 6, 3] and part["raster_val"].tolist()[2:4] == [heath, wood]


def test_a_land_file_with_zooms_makes_a_map_of_its_own_name(tmp_path, monkeypatch):
    # The app draws the new pieces lighter, and My spots reads zoom 8: an old map must never lie under the new name.
    master = tmp_path / "m.parquet"
    today = pd.Timestamp.now().normalize()
    pd.DataFrame([{**_day(0, lat, lon, 8.0), "Date": today + pd.Timedelta(days=d)} for d in range(7)
                  for lat in (45.0, 45.05, 45.1) for lon in (7.0, 7.05, 7.1)]).to_parquet(master)
    piece = box(7.04, 45.04, 7.05, 45.05)
    monkeypatch.setenv("ANZ_WEATHER_DATA", str(master))
    monkeypatch.setattr(maplayer, "get_land_cover_mapping", lambda code: {"porcini": [611], "morel": [611]})
    monkeypatch.setitem(maplayer.REGIONS, "ANZ", maplayer.Region("ANZ", "EPSG:3577", spectacles=False))
    monkeypatch.setattr(maplayer, "tile", lambda geojson, mbtiles, *_: mbtiles.write_bytes(b"x"))
    monkeypatch.setattr(maplayer, "to_pmtiles", lambda mbtiles, pmtiles: bool(pmtiles.write_bytes(b"x")))
    monkeypatch.setattr(maplayer, "offline_copy", lambda pmtiles, out: out.write_bytes(b"x"))
    up = []
    monkeypatch.setattr(maplayer, "upload", lambda path, key: up.append(key))
    monkeypatch.setenv("ANZ_CLIPPED_GPKG", _zoomed(tmp_path / "new.gpkg", [(611, 8, piece)]))
    maplayer.build_map("ANZ")
    assert up == ["ANZ/anz_forecast_adv.pmtiles", "ANZ/anz_forecast_offline.pmtiles"]
    # Without the smaller copy the map is up all the same.
    monkeypatch.setattr(maplayer, "offline_copy", lambda *_: 1 / 0)
    maplayer.build_map("ANZ")
    assert up[2:] == ["ANZ/anz_forecast_adv.pmtiles"]
    monkeypatch.setenv("ANZ_CLIPPED_GPKG", _land(tmp_path / "old.gpkg", [(611, piece)]))
    maplayer.build_map("ANZ")
    assert up[3:] == ["ANZ/anz_forecast.pmtiles"]


def test_cells_are_twice_as_wide_where_the_region_says_so():
    from maplayer_forecast import cell_middles
    at = np.array([[7.55, 45.05]])
    assert cell_middles(at, 8)[0] == pytest.approx([7.55625, 45.05625])
    assert cell_middles(at, 8, 2)[0] == pytest.approx([7.5375, 45.0375])
    assert cell_middles(at, 3, 2)[0] == pytest.approx(cell_middles(at, 3)[0])     # the coarsest are the same


def test_a_place_without_a_score_leaves_it_to_its_neighbours():
    from scipy.spatial import Delaunay
    corners = np.array([[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]])
    values = np.array([4.0, 8.0, np.nan]).reshape(3, 1, 1)
    at = np.array([[0.25, 0.5], [2.0, 2.0]])
    scores = maplayer.score_between(Delaunay(corners), at, np.array([311, 311]), [{311}], values)
    assert scores[0, 0, 0] == pytest.approx(6.0) and np.isnan(scores[0, 1, 0])


def test_a_piece_past_the_last_places_takes_the_nearest_ones_scores():
    from scipy.spatial import Delaunay
    corners = np.array([[0.0, 0.0], [0.2, 0.0], [0.0, 0.2]])
    values = np.array([4.0, 8.0, np.nan]).reshape(3, 1, 1)
    at = np.array([[0.05, 0.1], [0.1, -0.02], [0.202, 0.0]])
    scores = maplayer.score_between(Delaunay(corners), at, np.full(3, 311), [{311}], values, beyond=True)
    assert scores[0, :2, 0] == pytest.approx([6.0, 6.0]) and 7.9 < scores[0, 2, 0] < 8


def test_every_region_is_thinned_evenly(monkeypatch, tmp_path):
    # Dropping the densest pieces at low zooms emptied Russia east of 45 E, and regions
    # thinned in different ways would not match at their borders.
    run = []
    monkeypatch.setattr(maplayer.shutil, "which", lambda name: name)
    monkeypatch.setattr(maplayer.subprocess, "run", lambda command, check: run.append(command))
    maplayer.tile(tmp_path / "a.geojson", tmp_path / "a.mbtiles", "se_forecast")
    assert "--drop-fraction-as-needed" in run[0] and "--drop-densest-as-needed" not in run[0]
    assert "-z6" in run[0]
    maplayer.tile(tmp_path / "a.geojson", tmp_path / "a.mbtiles", "se_forecast", zoomed=True)
    assert "-z8" in run[1] and "--drop-fraction-as-needed" in run[1]
    backend = os.path.join(os.path.dirname(__file__), "..", "backend")
    scripts = [os.path.join(folder, name) for folder, _, names in os.walk(backend)
               for name in names if name.endswith("_MapLayer.py")]
    regions = []
    for path in scripts:
        with open(path, encoding="utf-8") as f:
            regions.append(f.read().split('build_map("')[1].split('"')[0])
        assert os.path.basename(path) == f"{regions[-1]}_MapLayer.py"
    assert sorted(regions) == sorted(maplayer.REGIONS)
