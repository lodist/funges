/**
 * The relief around a place, cut out of the shading the map lies on: a spot
 * without a photo still gets a picture of its own.
 */
import { PMTiles } from 'pmtiles';
import { hydrateOfflineSources } from '@/lib/offlineCache';
import { protocol } from '@/lib/pmtiles-protocol';
import { tilePosition } from '@/lib/spot-scores';

/** The map styles' hillshade source (relief.test.ts holds them together). */
export const RELIEF_TILES =
  'https://data.fung.es/basemap/hillshade_z10.pmtiles';
const ZOOM = 10;
const TILE = 256;
/** How far down the picture the spot lies: a name covers the lower part
 *  (SpotTerrain.tsx puts its pin at the same height). */
const SPOT_AT = 0.38;

/** The tiles a picture needs, and where each one lies in it. `scale` is how
 *  much larger than the tiles the picture is drawn. */
export function reliefTiles(
  lat: number,
  lon: number,
  width: number,
  height: number,
  scale: number
) {
  const { column, row, x, y } = tilePosition(lat, lon, ZOOM);
  const size = TILE * scale;
  // The spot's own tile, placed so that the spot lies where it should.
  const left = width / 2 - x * size;
  const top = height * SPOT_AT - y * size;
  const tiles = [];
  for (let dy = -Math.ceil(top / size); top + dy * size < height; dy++)
    for (let dx = -Math.ceil(left / size); left + dx * size < width; dx++)
      tiles.push({
        column: column + dx,
        row: row + dy,
        left: left + dx * size,
        top: top + dy * size,
        size,
      });
  return tiles;
}

/** Draws the shadows of the land around a place; the canvas's own background
 *  is the land. False when none of it could be read. */
export async function drawRelief(
  canvas: HTMLCanvasElement,
  lat: number,
  lon: number
): Promise<boolean> {
  const pen = canvas.getContext('2d');
  if (!pen) return false;
  await hydrateOfflineSources().catch(() => {});
  const source = protocol.get(RELIEF_TILES) ?? new PMTiles(RELIEF_TILES);
  const { width, height } = canvas;
  const images = await Promise.all(
    reliefTiles(lat, lon, width, height, 2).map(async tile => {
      const found = await source
        .getZxy(ZOOM, tile.column, tile.row)
        .catch(() => undefined);
      return found
        ? { ...tile, image: await createImageBitmap(new Blob([found.data])) }
        : null;
    })
  );
  pen.clearRect(0, 0, width, height);
  pen.imageSmoothingQuality = 'high';
  for (const tile of images)
    if (tile)
      pen.drawImage(tile.image, tile.left, tile.top, tile.size, tile.size);
  return images.some(Boolean);
}
