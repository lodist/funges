/**
 * The land's heights, for the map's 3D view of a forecast area. The file is
 * built by scripts/build_height_tiles.py and only covers the Alps so far.
 */
import type { Geometry } from 'geojson';
import type { RasterDEMSourceSpecification } from 'maplibre-gl';
import { PMTiles } from 'pmtiles';
import { protocol } from '@/lib/pmtiles-protocol';
import { tilePosition } from '@/lib/spot-scores';

/** West, south, east, north. */
export type Bounds = [number, number, number, number];

export const TERRAIN_TILES =
  import.meta.env.VITE_TERRAIN_TILES_URL ||
  'https://data.fung.es/basemap/heights_alps_z10.pmtiles';

export const TERRAIN_SOURCE_ID = 'terrain';
export const TERRAIN_SOURCE: RasterDEMSourceSpecification = {
  type: 'raster-dem',
  url: `pmtiles://${TERRAIN_TILES}`,
  encoding: 'terrarium',
  tileSize: 256,
};

/** Where an area can be seen in 3D. Half a degree and more inside the file's
 *  own box: past its last tile the land drops to the sea. */
const TERRAIN_AREA: Bounds = [5.2, 43.6, 16.2, 48.3];

/** Under this difference in height (m) the 3D view is only a tilted map. */
const HILLY_M = 300;

// One tile of this zoom is 110 km wide in the Alps, 430 m a pixel: enough to
// tell hills from a plain, and the next areas someone taps are in it too.
const ZOOM = 8;
const TILE = 256;

/** The box around a shape, or null for one without an extent (a point). */
export function geometryBounds(geometry: Geometry): Bounds | null {
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')
    return null;
  const rings =
    geometry.type === 'Polygon'
      ? geometry.coordinates
      : geometry.coordinates.flat();
  const points = rings.flat();
  if (!points.length) return null;
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);
  return [
    Math.min(...lngs),
    Math.min(...lats),
    Math.max(...lngs),
    Math.max(...lats),
  ];
}

export const terrainCovers = ([west, south, east, north]: Bounds) =>
  west >= TERRAIN_AREA[0] &&
  south >= TERRAIN_AREA[1] &&
  east <= TERRAIN_AREA[2] &&
  north <= TERRAIN_AREA[3];

type Pixels = Uint8ClampedArray;

async function readTile(column: number, row: number): Promise<Pixels | null> {
  const source = protocol.get(TERRAIN_TILES) ?? new PMTiles(TERRAIN_TILES);
  protocol.add(source); // the map reads the same file next
  const found = await source.getZxy(ZOOM, column, row);
  if (!found) return null;
  const image = await createImageBitmap(new Blob([found.data]), {
    colorSpaceConversion: 'none',
  });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (!pen) return null;
  pen.drawImage(image, 0, 0);
  return pen.getImageData(0, 0, TILE, TILE).data;
}

const tiles = new Map<string, Promise<Pixels | null>>();

function heightTile(column: number, row: number) {
  const key = `${column}/${row}`;
  let tile = tiles.get(key);
  if (!tile) {
    tile = readTile(column, row);
    tiles.set(key, tile);
    // A failed read is tried again at the next tap.
    tile.catch(() => tiles.delete(key));
  }
  return tile;
}

/** Whether the land in a box is hilly enough to be worth seeing in 3D. */
export async function isHilly(
  bounds: Bounds,
  read: typeof heightTile = heightTile
): Promise<boolean> {
  const [west, south, east, north] = bounds;
  const from = tilePosition(north, west, ZOOM);
  const to = tilePosition(south, east, ZOOM);
  let lowest = Infinity;
  let highest = -Infinity;
  for (let row = from.row; row <= to.row; row++)
    for (let column = from.column; column <= to.column; column++) {
      const pixels = await read(column, row);
      if (!pixels) continue;
      const left = column === from.column ? Math.floor(from.x * TILE) : 0;
      const right = column === to.column ? Math.floor(to.x * TILE) : TILE - 1;
      const top = row === from.row ? Math.floor(from.y * TILE) : 0;
      const bottom = row === to.row ? Math.floor(to.y * TILE) : TILE - 1;
      for (let y = top; y <= bottom; y++)
        for (let x = left; x <= right; x++) {
          const at = (y * TILE + x) * 4;
          const metres = pixels[at] * 256 + pixels[at + 1] - 32768;
          lowest = Math.min(lowest, metres);
          highest = Math.max(highest, metres);
        }
    }
  return highest - lowest >= HILLY_M;
}
