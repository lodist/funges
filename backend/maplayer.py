"""The nightly forecast map of one region: every land piece where a species can grow, with its scores for
today and the last forecast day. The six *_MapLayer.py scripts only name their region.

The land pieces (`<REGION>_CLIPPED_GPKG`: the triangles between the places, cut to the wild land) are read a few
thousand at a time, and the ones on the map go straight to disk, already simplified. Loaded whole, Russia's took
11.3 GB on 29 Dec 2026, for 189,097 pieces of which 60,099 were drawn.

A land file with a `zoom` column (funges-lab, tools/regions/land_shapes.py) follows the real woods, cut into square
cells, one set for each zoom from 3 to 8. A piece takes its cell's score, and the tiles go to zoom 8. Its map has a
name of its own, `<region>_forecast_adv`: the app draws it lighter than the old pieces, and reads zoom 8.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import traceback
from datetime import datetime
from pathlib import Path
from typing import NamedTuple

import boto3
import geopandas as gpd
import numpy as np
import pandas as pd
import pyarrow.compute as pc
import pyarrow.parquet as pq
import pyogrio
import shapely
from pyproj import Transformer
from scipy.spatial import Delaunay, cKDTree

import r2
from maplayer_forecast import (CLOSE, INTERP_THRESHOLD, REACH, ZOOMED_TILES, cell_middles, cell_size, interp_props,
                               last_day, score_around, score_between, score_pieces, tile_zooms)
from species_registry import get_land_cover_mapping

_ROOT = Path(__file__).resolve().parents[1]
FORECAST_DAYS = 7
BATCH = 4000            # land pieces read and scored at a time
SIMPLIFY = 0.01         # degrees
FAINT = 3.0             # a land file with zooms keeps a piece from this score on; the app's colour starts there
FINE = 8                # `zoom` of the finest pieces in a land file that has one, and of its last tiles
OFFLINE = 7             # the last zoom in the file for the app's offline packages: a third of the whole map's size


class Region(NamedTuple):
    folder: str             # on R2
    proj: str               # its distances, in metres, find each piece's nearest places
    spectacles: bool = True
    wide: int = 1           # how many times wider than the others' its cells are in a land file with zooms


REGIONS = {
    "SE": Region("EU/SE", "EPSG:3035"),
    "NE": Region("EU/NE", "EPSG:3035"),
    "USE": Region("USA/USE", "EPSG:5070"),
    "USW": Region("USA/USW", "EPSG:5070"),
    # Australian Albers: distances within 6% in New Zealand.
    "ANZ": Region("ANZ", "EPSG:3577"),
    # North Pole LAEA Russia: distances within ~10% from 41° N to the pole, Kaliningrad to Chukotka. Europe's
    # EPSG:3035 is far off past the Urals. No spectacles yet: bloom.py has no normals for Russia (NORMALS_MACRO),
    # so the picker says there is no forecast for them, as it does wherever a spectacle is not drawn. Twice as wide
    # cells: its places lie 13 to 22 km apart, not 10, and at the others' size it had 13 million pieces.
    "RU": Region("RU", "EPSG:3576", spectacles=False, wide=2),
}


def load_dotenv(path):
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.strip().partition("=")
        if sep and key.strip() and not key.startswith("#"):
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def required_env(name):
    value = os.getenv(name)
    if value is None or not value.strip():
        raise RuntimeError(f"Missing required environment variable {name}")
    return value


def local_copy(path, suffix):
    """(a local path, whether the caller deletes it). R2 is read with the credentials: data.fung.es serves neither
    the masters nor the land pieces."""
    if str(path).startswith(("http://", "https://")):
        return r2.download_to_temp(path, suffix), True
    return path, False


def load_weather(path, today):
    """What the map uses of the region's master: Date, coordinates and the *_score columns, from a week before the
    latest day up to today onwards. Anchoring on the latest past day (not today) keeps a stale file mapping its
    last week. Read in parts: the master holds three to four weeks of every place."""
    local, downloaded = local_copy(path, ".parquet")
    try:
        with pq.ParquetFile(local) as master:
            columns = ["Date", "Latitude", "Longitude"] + [c for c in master.schema_arrow.names if c.endswith("_score")]
            latest = [None, None]       # up to today, of all
            for part in master.iter_batches(columns=["Date"]):
                days = part.column(0)
                for i, some in enumerate((days.filter(pc.less_equal(days, pd.Timestamp(today))), days)):
                    latest[i] = max((d for d in (latest[i], pc.max(some).as_py()) if d is not None), default=None)
            start = pd.Timestamp(latest[0] or latest[1]).normalize() - pd.Timedelta(days=7)
            parts = [part.filter(pc.greater_equal(part.column("Date"), start)).to_pandas()
                     for part in master.iter_batches(columns=columns)]
        return pd.concat([p for p in parts if len(p)], ignore_index=True)
    finally:
        if downloaded:
            os.unlink(local)


def today_places(df, today):
    """One row per place, sorted by latitude and longitude: today's scores, or the latest before them if today's
    have not landed yet (the map never blanks)."""
    past = df[df["Date"] <= today]
    return past.sort_values("Date", ascending=False).groupby(["Latitude", "Longitude"]).first().reset_index()


def forecast_ends(df, places, columns, today):
    """Each place's scores on its first and its last forecast day, as two arrays (places x columns), NaN where it
    has none. The last day is each place's own: the fetch runs near UTC midnight, so the westernmost places (UK,
    Ireland, Iceland) end a day before the Nordics, and one last day for all would read as 0 there and fade whole
    regions out on the slider."""
    day = df["Date"].dt.normalize()
    days = sorted(d for d in day.unique() if d >= today)[:FORECAST_DAYS]
    if len(days) < 2:
        days = sorted(day.unique())[-FORECAST_DAYS:]        # a stale master
    print(f"Forecast window: {[str(pd.Timestamp(d).date()) for d in days]}")
    window = df[(day >= days[0]) & (day <= days[-1])]
    window = window.assign(Date=day[window.index], _lat=window["Latitude"].round(3),
                           _lon=window["Longitude"].round(3)).sort_values("Date")
    keys = list(zip(places["Latitude"].round(3), places["Longitude"].round(3)))
    return [window.drop_duplicates(["_lat", "_lon"], keep=keep).set_index(["_lat", "_lon"])
            .reindex(columns=columns).reindex(keys).to_numpy(float) for keep in ("first", "last")]


def place_triangles(places):
    """The triangles between the places. A land piece off all of them is not drawn."""
    points = places[["Longitude", "Latitude"]].to_numpy(float)
    triangles = shapely.buffer(shapely.polygons(points[Delaunay(points).simplices]), 0)
    return shapely.STRtree(triangles[shapely.is_valid(triangles)])


def has_zooms(path):
    return "zoom" in pyogrio.read_info(path)["fields"]


def zoomed_pieces(path, batch=BATCH):
    """The pieces of a land file with a `zoom` column, `batch` rows at a time: (land cover, zoom, outlines)."""
    with pyogrio.open_arrow(path, columns=["raster_val", "zoom"], batch_size=batch, use_pyarrow=True) as (meta, batches):
        for batch in batches:
            wkb = batch.column(meta["geometry_name"] or "wkb_geometry").to_numpy(zero_copy_only=False)
            yield (batch.column("raster_val").to_numpy(zero_copy_only=False),
                   batch.column("zoom").to_numpy(zero_copy_only=False), shapely.from_wkb(wkb))


def land_pieces(path):
    """The land pieces, BATCH rows at a time: (their land cover, their outlines). The file lists an outline once for
    every land cover it touches; the piece takes the first."""
    seen = set()
    with pyogrio.open_arrow(path, columns=["raster_val"], batch_size=BATCH, use_pyarrow=True) as (meta, batches):
        for batch in batches:
            wkb = batch.column(meta["geometry_name"] or "wkb_geometry").to_pylist()
            cover = batch.column("raster_val").to_numpy(zero_copy_only=False)
            new = []
            for i, outline in enumerate(wkb):
                key = hashlib.blake2b(outline, digest_size=16).digest()
                if key not in seen:
                    seen.add(key)
                    if not pd.isna(cover[i]):
                        new.append(i)
            yield cover[new], shapely.from_wkb([wkb[i] for i in new])


def write_map(geojson, path, places, scores, species, habitats, proj):
    """Write the pieces on the map as GeoJSON: those where some species reaches INTERP_THRESHOLD today or on the last
    forecast day, the same pieces on both, so none pops in or out. `scores`: the places' own (places x days x species),
    the days being today and the forecast's first and last."""
    transformer = Transformer.from_crs("EPSG:4326", proj, always_xy=True)
    lon, lat = places["Longitude"].to_numpy(float), places["Latitude"].to_numpy(float)
    xy_m = np.column_stack(transformer.transform(lon, lat))
    tree, triangles = cKDTree(xy_m), place_triangles(places)
    known = set().union(*habitats)
    pieces = drawn = 0
    geojson.write('{"type": "FeatureCollection", "features": [')
    for cover, outlines in land_pieces(path):
        pieces += len(cover)
        grows = np.isin(cover, list(known))
        cover, outlines = cover[grows], outlines[grows]
        on = np.unique(triangles.query(outlines, predicate="intersects")[0])
        cover, outlines = cover[on], outlines[on]
        middle = shapely.centroid(outlines)
        centres = np.column_stack(transformer.transform(shapely.get_x(middle), shapely.get_y(middle)))
        today, first, last = score_pieces(tree, xy_m, centres, cover, habitats, scores)
        today = np.nan_to_num(today)
        last = last_day(today, first, last)
        high = np.flatnonzero(np.maximum(today, last).max(axis=1, initial=0.0) >= INTERP_THRESHOLD)
        shapes = shapely.simplify(outlines[high], SIMPLIFY, preserve_topology=True)
        valid = shapely.is_valid(shapes)
        for i, shape in zip(high[valid], shapely.to_geojson(shapes[valid])):
            props = interp_props(dict(zip(species, today[i].tolist())), dict(zip(species, last[i].tolist())))
            geojson.write(f'{"," if drawn else ""}\n{{"type": "Feature", "properties": {json.dumps(props)}, '
                          f'"geometry": {shape}}}')
            drawn += 1
    geojson.write("\n]}")
    print(f"{drawn:,} of {pieces:,} land pieces on the map (today == forecast)")


def write_zoomed_map(geojson, path, places, scores, species, habitats, wide=1):
    """write_map for a land file with a `zoom` column: every piece goes to the tiles of its own zoom. Pieces are kept
    down to FAINT: cut off at INTERP_THRESHOLD, a cell just under it left a square hole beside one just over it."""
    points = places[["Longitude", "Latitude"]].to_numpy(float)
    between, tree = Delaunay(points), cKDTree(points)
    known = list(set().union(*habitats))
    pieces = drawn = 0
    geojson.write('{"type": "FeatureCollection", "features": [')
    for cover, zoom, outlines in zoomed_pieces(path):
        pieces += len(cover)
        grows = np.isin(cover, known)
        cover, zoom, outlines = cover[grows], zoom[grows], outlines[grows]
        middle = shapely.centroid(outlines)
        middle = np.column_stack((shapely.get_x(middle), shapely.get_y(middle)))
        values = np.full((scores.shape[1], len(cover), len(habitats)), np.nan)
        for z in np.unique(zoom):
            at = zoom == z
            cells = cell_middles(middle[at], z, wide)
            if z >= CLOSE:
                cells = score_between(between, cells, cover[at], habitats, scores)
            else:
                cells = score_around(tree, cells, cover[at], habitats, scores, REACH * cell_size(z, wide))
            # A cell on the coast can have its middle off the triangles, or no place of its own.
            own = score_between(between, middle[at], cover[at], habitats, scores, beyond=True)
            values[:, at] = np.where(np.isfinite(cells), cells, own)
        today, first, last = values
        today = np.nan_to_num(today)
        last = last_day(today, first, last)
        high = np.flatnonzero(np.maximum(today, last).max(axis=1, initial=0.0) >= FAINT)
        shapes = shapely.to_geojson(shapely.transform(outlines[high], lambda xy: xy.round(5)))      # to the metre
        for i, shape in zip(high, shapes):
            props = interp_props(dict(zip(species, today[i].tolist())), dict(zip(species, last[i].tolist())), FAINT)
            geojson.write(f'{"," if drawn else ""}\n{{"type": "Feature", "tippecanoe": {json.dumps(tile_zooms(zoom[i]))}, '
                          f'"properties": {json.dumps(props)}, "geometry": {shape}}}')
            drawn += 1
    geojson.write("\n]}")
    print(f"{drawn:,} of {pieces:,} land pieces on the map (today == forecast)")


class ZoomedLand:
    """The pieces of a land file with a `zoom` column for the spectacles, a GeoDataFrame at a time, each time anew."""

    def __init__(self, path):
        self.path = path

    def __iter__(self):
        for cover, zoom, outlines in zoomed_pieces(self.path, batch=25 * BATCH):
            yield gpd.GeoDataFrame({"raster_val": cover, "zoom": zoom}, geometry=outlines, crs="EPSG:4326")


def land_cover(path):
    """Every land piece with its land cover, for the spectacles drawn on the land (fall foliage colours the woods,
    wattle blooms in the bush). Loaded only when one is in season."""
    if has_zooms(path):
        return ZoomedLand(path)
    cover, outlines = map(np.concatenate, zip(*land_pieces(path)))
    return gpd.GeoDataFrame({"raster_val": cover}, geometry=outlines, crs="EPSG:4326")


def tile(geojson, mbtiles, layer, zoomed=False):
    """`zoomed`: the pieces come from a land file with a `zoom` column, already drawn for each zoom."""
    exe = shutil.which("tippecanoe")
    if exe is None:
        print("tippecanoe not found. MBTiles generation skipped.")
        return
    print("Running tippecanoe...")
    subprocess.run([
        exe,
        "-o", str(mbtiles),
        *(ZOOMED_TILES if zoomed else
          # -d9: ~1.2km coord grid at z6, ~half the vertices of -d10 again; drops the smallest slivers
          ["-z6", "-d9", "--simplification=4"]),
        "--force",
        # The same share of pieces everywhere at zooms 0-5. Dropping the densest emptied Russia
        # east of 45° E, where the places lie twice as far apart.
        "--drop-fraction-as-needed",
        "-l", layer,
        str(geojson),
    ], check=True)


def to_pmtiles(mbtiles, pmtiles):
    exe = shutil.which("pmtiles")
    if exe is None:
        print("pmtiles CLI not found. PMTiles conversion skipped.")
        return False
    subprocess.run([exe, "convert", str(mbtiles), str(pmtiles)], check=True)
    return True


def offline_copy(pmtiles, out):
    """The map without its last zoom, for the app's offline packages."""
    subprocess.run([shutil.which("pmtiles"), "extract", str(pmtiles), str(out), f"--maxzoom={OFFLINE}"], check=True)


def upload(path, key):
    r2.client().put_object(Bucket=required_env("R2_BUCKET_NAME"), Key=key, Body=Path(path).read_bytes(),
                           ContentType="application/octet-stream")
    print(f"Uploaded to R2: {key}")


def build_map(code):
    """Build and upload the region's forecast tiles, then the spectacles in season there."""
    print(f"Script started at {datetime.now()}")
    load_dotenv(_ROOT / ".env")
    load_dotenv(_ROOT / ".env.secret")
    region, name = REGIONS[code], f"{code.lower()}_forecast"
    master, pieces = required_env(f"{code}_WEATHER_DATA"), required_env(f"{code}_CLIPPED_GPKG")
    species = get_land_cover_mapping(code)
    columns = [f"{s}_score" for s in species]
    today = pd.Timestamp(datetime.now()).normalize()

    df = load_weather(master, today)
    places = today_places(df, today)
    scores = np.stack([places.reindex(columns=columns).to_numpy(float), *forecast_ends(df, places, columns, today)],
                      axis=1)
    places = places[["Latitude", "Longitude"]]
    del df
    print(f"Scores loaded: {len(places):,} places, {len(species)} species")

    local, downloaded = local_copy(pieces, ".gpkg")
    try:
        with tempfile.TemporaryDirectory() as folder:
            geojson, mbtiles, pmtiles = (Path(folder) / f"{name}.{kind}" for kind in ("geojson", "mbtiles", "pmtiles"))
            zoomed, habitats = has_zooms(local), [set(v) for v in species.values()]
            with open(geojson, "w", encoding="utf-8") as f:
                if zoomed:
                    write_zoomed_map(f, local, places, scores, list(species), habitats, region.wide)
                else:
                    write_map(f, local, places, scores, list(species), habitats, region.proj)
            # Today's scores and the slider's last day are one tileset: the app draws day 0 from it too.
            tile(geojson, mbtiles, name, zoomed)
            if mbtiles.exists() and to_pmtiles(mbtiles, pmtiles):
                upload(pmtiles, f"{region.folder}/{name}{'_adv' if zoomed else ''}.pmtiles")
                if zoomed:
                    # The map is up: without this one, the offline packages keep yesterday's.
                    try:
                        offline = Path(folder) / f"{name}_offline.pmtiles"
                        offline_copy(pmtiles, offline)
                        upload(offline, f"{region.folder}/{name}_offline.pmtiles")
                    except Exception:
                        traceback.print_exc()

        # Cherry blossom, wattle, ...: their own tilesets, each only in its season; see bloom.py. The forecast is up by
        # now, so a failure here is printed and the run carries on.
        if region.spectacles:
            try:
                from bloom import build_spectacles
                build_spectacles(master, code.lower(), region.folder, to_pmtiles, upload, land=lambda: land_cover(local))
            except Exception:
                traceback.print_exc()
    finally:
        if downloaded:
            os.unlink(local)
    print(f"Script ended at {datetime.now()}")
