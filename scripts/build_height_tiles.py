#!/usr/bin/env python3
"""The land's heights as tiles, for the map's 3D view (src/lib/terrain.ts).

Same source as the relief shading (build_hillshade_tiles.py): AWS Terrain Tiles, Terrarium
encoded. Here the heights themselves are kept, rounded to whole metres with the sea at 0, as
lossless WebP a third the size of the source's PNG. Zoom 10 is about 100 m a pixel in the Alps;
zoom 12 looked the same in the view and takes ten times the space.

One file per map tile of zoom 4, named <x>_<y>: Cloudflare keeps no file over 512 MB.

  python scripts/build_height_tiles.py build     # download, encode and pack -> ../terrain_cache/heights_z10
  python scripts/build_height_tiles.py upload    # -> R2 (needs R2_* env)

Files already there are kept, so a build or upload that broke off goes on where it stopped.
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import io
import os
import sys
import time
from collections import defaultdict
from functools import cache
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_hillshade_tiles as shade  # noqa: E402

# West, south, east, north, in the order they are built. Same boxes as REGION_BBOX in
# src/store/mapStore.ts, where the map offers 3D.
BOXES = {
    "eu": (-25.0, 27.0, 45.0, 72.0),
    "us": (-125.0, 24.0, -66.0, 50.0),
    "anz": (112.0, -48.0, 179.0, -10.0),
    "ru": (19.0, 41.0, 180.0, 82.0),
}
# Degrees built past each box: where the tiles end the land drops to 0, a cliff the view must not reach.
MARGIN = 1.0
FILE_ZOOM, MIN_ZOOM, MAX_ZOOM = 4, 6, 10
# The tiles are made in blocks: one of this zoom with all those under it.
BLOCK_ZOOM = 8
# Metres. Where a block's own tile lies deeper than this all over, those under it are open sea and not
# downloaded. Not 0: the coarser tile can miss a small island, but not the shallows around it.
OPEN_SEA = -50
DOWNLOADS = 8  # at once, per process
OUT = shade.CACHE / "heights_z10"
R2_FOLDER = "basemap/heights_z10"

Tile = tuple[int, int, int]


def cover(box: tuple[float, float, float, float], z: int) -> set[Tile]:
    west, south, east, north = box
    x0, y0 = shade.lonlat_to_tile(max(west - MARGIN, -180), north + MARGIN, z)
    x1, y1 = shade.lonlat_to_tile(min(east + MARGIN, 180), south - MARGIN, z)
    return {(z, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}


def parent(at: Tile, zoom: int) -> Tile:
    z, x, y = at
    return zoom, x >> (z - zoom), y >> (z - zoom)


def files() -> dict[Tile, dict[Tile, list[Tile]]]:
    """The tiles of each file, by the block they are made in; those above the blocks each on their own."""
    out: dict[Tile, dict[Tile, list[Tile]]] = {}
    seen: set[Tile] = set()
    for box in BOXES.values():
        for z in range(MIN_ZOOM, MAX_ZOOM + 1):
            for at in sorted(cover(box, z) - seen):
                seen.add(at)
                block = parent(at, min(z, BLOCK_ZOOM))
                out.setdefault(parent(at, FILE_ZOOM), defaultdict(list))[block].append(at)
    return out


def encode(elevation: np.ndarray) -> bytes:
    """Terrarium (red * 256 + green + blue / 256 - 32768) in whole metres: blue stays 0."""
    metres = np.round(np.maximum(elevation, 0)).astype(int) + 32768
    rgb = np.stack([metres // 256, metres % 256, np.zeros_like(metres)], axis=-1).astype(np.uint8)
    out = io.BytesIO()
    Image.fromarray(rgb).save(out, "WEBP", lossless=True, quality=100, method=4)
    return out.getvalue()


@cache
def sea() -> bytes:
    return encode(np.zeros((256, 256)))


def heights(at: Tile) -> np.ndarray:
    path = shade.png_path(*at)
    data = path.read_bytes() if path.exists() else shade.fetch(*at)
    if data is None:
        raise RuntimeError(f"no source tile {at}: a hole in the land would show as a pit")
    return shade.decode_terrarium(data)


def is_open_sea(at: Tile, block: Tile, coarse: np.ndarray) -> bool:
    """Whether the block's own tile, `coarse`, has nothing but deep sea where `at` lies."""
    z, x, y = at
    size = 256 >> (z - block[0])
    left, top = (x - (block[1] << (z - block[0]))) * size, (y - (block[2] << (z - block[0]))) * size
    return bool(coarse[top : top + size, left : left + size].max() < OPEN_SEA)


def make(block: Tile, wanted: list[Tile]) -> dict[Tile, bytes]:
    coarse = heights(block)
    out = {at: sea() for at in wanted if is_open_sea(at, block, coarse)}
    rest = [at for at in wanted if at not in out]
    with cf.ThreadPoolExecutor(DOWNLOADS) as pool:
        for at, elevation in zip(rest, pool.map(lambda at: coarse if at == block else heights(at), rest)):
            out[at] = encode(elevation) if elevation.max() > 0 else sea()
    return out


def file_path(at: Tile) -> Path:
    return OUT / f"{at[1]}_{at[2]}.pmtiles"


def pack(name: Tile, tiles: dict[Tile, bytes]) -> Path:
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer

    zooms = {z for z, _, _ in tiles}
    size = 360 / 2 ** name[0]
    west = -180 + name[1] * size
    north, south = (upper_edge(name[2] + edge, name[0]) for edge in (0, 1))
    path, part = file_path(name), file_path(name).with_suffix(".part")
    with open(part, "wb") as f:
        writer = Writer(f)
        for at in sorted(tiles, key=lambda at: zxy_to_tileid(*at)):
            writer.write_tile(zxy_to_tileid(*at), tiles[at])
        writer.finalize(
            {
                "tile_type": TileType.WEBP,
                "tile_compression": Compression.NONE,
                "min_zoom": min(zooms),
                "max_zoom": max(zooms),
                "min_lon_e7": int(west * 1e7),
                "min_lat_e7": int(south * 1e7),
                "max_lon_e7": int((west + size) * 1e7),
                "max_lat_e7": int(north * 1e7),
                "center_zoom": 8,
                "center_lon_e7": int((west + size / 2) * 1e7),
                "center_lat_e7": int((south + north) / 2 * 1e7),
            },
            {
                "name": "Funges heights",
                "description": "Heights in whole metres (Terrarium encoding) from AWS Terrain Tiles.",
                "attribution": "Terrain: Mapzen / AWS Terrain Tiles",
                "format": "webp",
            },
        )
    return part.replace(path)


def upper_edge(y: int, z: int) -> float:
    """The latitude of a tile's upper edge."""
    return float(np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y / 2**z)))))


def build(only: list[str]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    started, missing = time.time(), 0
    todo = {name: blocks for name, blocks in files().items() if not file_path(name).exists()}
    if only:
        todo = {name: blocks for name, blocks in todo.items() if file_path(name).stem in only}
    print(f"{len(todo)} files to build, {sum(len(t) for b in todo.values() for t in b.values()):,} tiles", flush=True)
    with cf.ProcessPoolExecutor(max(1, (os.cpu_count() or 2) - 2)) as pool:
        jobs = {name: [pool.submit(make, block, wanted) for block, wanted in blocks.items()]
                for name, blocks in todo.items()}
        for done, name in enumerate(list(jobs), 1):
            try:
                tiles = {at: data for job in jobs.pop(name) for at, data in job.result().items()}
            except RuntimeError as error:
                missing += 1
                print(f"{file_path(name).name}: {error}", flush=True)
                continue
            path = pack(name, tiles)
            print(f"{done}/{len(todo)} {path.name}: {len(tiles):,} tiles, {path.stat().st_size / 1e6:.1f} MB, "
                  f"{(time.time() - started) / 60:.0f} min", flush=True)
    if missing:
        sys.exit(f"{missing} files missing: run it again")


def upload() -> None:
    import boto3
    from botocore.exceptions import ClientError

    shade.load_dotenv(shade.ROOT.parent / ".env.secret")
    client = boto3.client(
        "s3",
        endpoint_url=os.environ["R2_ENDPOINT_URL"],
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
    )
    for path in sorted(OUT.glob("*.pmtiles")):
        where = {"Bucket": os.environ["R2_BUCKET_NAME"], "Key": f"{R2_FOLDER}/{path.name}"}
        try:
            if client.head_object(**where)["ContentLength"] == path.stat().st_size:
                continue
        except ClientError:
            pass
        client.upload_file(str(path), *where.values(), ExtraArgs={"ContentType": "application/octet-stream"})
        print(f"{where['Key']}: {path.stat().st_size / 1e6:.1f} MB", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("cmd", choices=["build", "upload"])
    parser.add_argument("only", nargs="*", help="build only these files, such as 8_5")
    args = parser.parse_args()
    if args.cmd == "build":
        build(args.only)
    else:
        upload()


if __name__ == "__main__":
    main()
