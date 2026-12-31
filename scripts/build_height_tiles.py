#!/usr/bin/env python3
"""The land's heights as tiles, for the map's 3D view of an area (src/lib/terrain.ts).

Same source as the relief shading (build_hillshade_tiles.py): AWS Terrain Tiles, Terrarium
encoded. Here the heights themselves are kept, rounded to whole metres with the sea at 0, as
lossless WebP a third the size of the source's PNG. Zoom 10 is about 100 m a pixel in the Alps;
zoom 12 looked the same in the view and takes ten times the space.

  python scripts/build_height_tiles.py build     # download, encode and pack -> ../terrain_cache
  python scripts/build_height_tiles.py upload    # -> R2 (needs R2_* env)
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import io
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_hillshade_tiles as shade  # noqa: E402

# West, south, east, north. TERRAIN_AREA in src/lib/terrain.ts lies half a degree and more inside
# it: past the last tile the land drops to 0, a cliff the view must not reach.
BOX = (4.5, 43.0, 17.0, 48.9)
MIN_ZOOM, MAX_ZOOM = 6, 10
OUT = shade.CACHE / "heights_alps_z10.pmtiles"
R2_KEY = "basemap/heights_alps_z10.pmtiles"


def tiles() -> list[tuple[int, int, int]]:
    west, south, east, north = BOX
    out = []
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        x0, y0 = shade.lonlat_to_tile(west, north, z)
        x1, y1 = shade.lonlat_to_tile(east, south, z)
        out += [(z, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
    return out


def encode(elevation: np.ndarray) -> bytes:
    """Terrarium (red * 256 + green + blue / 256 - 32768) in whole metres: blue stays 0."""
    metres = np.round(np.maximum(elevation, 0)).astype(int) + 32768
    rgb = np.stack([metres // 256, metres % 256, np.zeros_like(metres)], axis=-1).astype(np.uint8)
    out = io.BytesIO()
    Image.fromarray(rgb).save(out, "WEBP", lossless=True, quality=100, method=4)
    return out.getvalue()


def tile(at: tuple[int, int, int]) -> bytes:
    path = shade.png_path(*at)
    if not path.exists():
        sys.exit(f"no source tile {at}: a hole in the land would show as a pit")
    return encode(shade.decode_terrarium(path.read_bytes()))


def build() -> None:
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer

    wanted = sorted(tiles(), key=lambda at: zxy_to_tileid(*at))
    with cf.ThreadPoolExecutor(shade.WORKERS) as pool:
        list(pool.map(shade.download_one, wanted))
    with cf.ProcessPoolExecutor(max(1, (os.cpu_count() or 2) // 2)) as pool:
        data = list(pool.map(tile, wanted, chunksize=8))
    west, south, east, north = (int(v * 1e7) for v in BOX)
    with open(OUT, "wb") as f:
        writer = Writer(f)
        for at, content in zip(wanted, data):
            writer.write_tile(zxy_to_tileid(*at), content)
        writer.finalize(
            {
                "tile_type": TileType.WEBP,
                "tile_compression": Compression.NONE,
                "min_zoom": MIN_ZOOM,
                "max_zoom": MAX_ZOOM,
                "min_lon_e7": west,
                "min_lat_e7": south,
                "max_lon_e7": east,
                "max_lat_e7": north,
                "center_zoom": 8,
                "center_lon_e7": (west + east) // 2,
                "center_lat_e7": (south + north) // 2,
            },
            {
                "name": "Funges heights",
                "description": "Heights in whole metres (Terrarium encoding) from AWS Terrain Tiles.",
                "attribution": "Terrain: Mapzen / AWS Terrain Tiles",
                "format": "webp",
            },
        )
    print(f"{len(wanted):,} tiles, {OUT.stat().st_size / 1e6:.1f} MB: {OUT}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("cmd", choices=["build", "upload"])
    if parser.parse_args().cmd == "build":
        build()
    else:
        shade.OUT_PMTILES, shade.R2_KEY = OUT, R2_KEY
        shade.cmd_upload()


if __name__ == "__main__":
    main()
