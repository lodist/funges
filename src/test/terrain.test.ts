import { describe, expect, it, vi } from 'vitest';
import { geometryBounds, isHilly, terrainCovers } from '@/lib/terrain';

const TILE = 256;

/** A height tile, encoded as the file's are: red * 256 + green - 32768 m. */
function tile(height: (x: number, y: number) => number) {
  const pixels = new Uint8ClampedArray(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) {
      const value = height(x, y) + 32768;
      pixels.set([value >> 8, value & 255, 0, 255], (y * TILE + x) * 4);
    }
  return pixels;
}

const LOCARNO = [8.85, 46.2, 8.92, 46.25] as [number, number, number, number];

describe('the heights behind the 3D view', () => {
  it('boxes a shape in, and has none for a point', () => {
    expect(
      geometryBounds({
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [8, 46],
              [9, 46],
              [9, 47],
              [8, 46],
            ],
          ],
          [
            [
              [7, 45],
              [7.5, 45],
              [7.5, 45.5],
              [7, 45],
            ],
          ],
        ],
      })
    ).toEqual([7, 45, 9, 47]);
    expect(geometryBounds({ type: 'Point', coordinates: [8, 46] })).toBeNull();
  });

  it('covers the Alps and nothing past them', () => {
    expect(terrainCovers(LOCARNO)).toBe(true);
    expect(terrainCovers([5.8, 52.1, 6, 52.3])).toBe(false); // Apeldoorn
    expect(terrainCovers([16.1, 47, 16.3, 47.1])).toBe(false); // across the edge
  });

  it('tells hills from a plain', async () => {
    const at = (height: number) => async () => tile(x => 200 + x * height);
    expect(await isHilly(LOCARNO, at(40))).toBe(true);
    expect(await isHilly(LOCARNO, at(0))).toBe(false);
  });

  it('reads only the ground inside the box', async () => {
    // A peak in the tile's far corner is not the area's.
    const read = async () => tile((x, y) => (x + y === 0 ? 4000 : 200));
    expect(await isHilly(LOCARNO, read)).toBe(false);
  });

  it('reads every tile the box lies on, and takes a missing one as unknown', async () => {
    const read = vi.fn(async (column: number) =>
      column % 2 ? null : tile(() => 500)
    );
    // Longitude 8.4375 is the edge between two tiles of zoom 8.
    expect(await isHilly([8.4, 46.2, 8.5, 46.25], read)).toBe(false);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
