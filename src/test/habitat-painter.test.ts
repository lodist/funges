import { describe, expect, it } from 'vitest';
import {
  paintTile,
  PIECE,
  piecesFor,
  TILE,
  type HabitatPalette,
} from '@/lib/habitat-painter';

/** Paints a tile from `step(column, row)`, the stored step of every column. */
const paint = (
  z: number,
  x: number,
  y: number,
  step: (column: number, row: number) => number,
  palette: HabitatPalette = 'ember'
) =>
  paintTile(
    z,
    x,
    y,
    palette,
    piecesFor(z, x, y).map(id => [
      id,
      Uint8Array.from({ length: PIECE * PIECE }, (_, i) =>
        step(id[1] * PIECE + (i % PIECE), id[2] * PIECE + Math.floor(i / PIECE))
      ),
    ])
  );
const pixel = (tile: Uint8ClampedArray, x: number, y: number) =>
  Array.from(tile.slice((y * TILE + x) * 4, (y * TILE + x) * 4 + 4));

// Zoom 9 over Tuscany; its columns are 12 px wide.
const [Z, X, Y] = [9, 272, 187];
const COLUMN = Math.floor((X * TILE) / 12) + 20;
const ROW = Math.floor((Y * TILE) / 12) + 20;
const alone = (column: number, row: number, step = 24) => {
  return (c: number, r: number) => (c === column && r === row ? step : 0);
};

describe('the habitat painter', () => {
  it('paints nothing where nothing grows', () => {
    expect(paint(Z, X, Y, () => 0)).toBeNull();
    expect(
      paintTile(
        Z,
        X,
        Y,
        'ember',
        piecesFor(Z, X, Y).map(id => [id, undefined])
      )
    ).toBeNull();
  });

  it('stands a column on its ground, as tall as its height says', () => {
    const tall = paint(Z, X, Y, alone(COLUMN, ROW))!;
    const low = paint(Z, X, Y, alone(COLUMN, ROW, 8))!;
    const painted = (tile: Uint8ClampedArray) => {
      const rows = new Set<number>();
      const columns = new Set<number>();
      for (let i = 0; i < TILE * TILE; i++)
        if (tile[i * 4 + 3]) {
          rows.add(Math.floor(i / TILE));
          columns.add(i % TILE);
        }
      return { rows, columns };
    };
    expect(painted(tall).columns.size).toBe(12);
    const foot = (ROW + 1) * 12 - Y * TILE;
    // The last pixels fade out towards the ground.
    expect(Math.max(...painted(tall).rows)).toBeGreaterThan(foot - 4);
    expect(Math.max(...painted(tall).rows)).toBeLessThan(foot);
    expect(painted(tall).rows.size).toBeGreaterThan(110);
    expect(painted(low).rows.size).toBeLessThan(60);
  });

  it('carries a tall column on into the tile above', () => {
    const lastRow = Math.floor(((Y + 1) * TILE) / 12);
    const above = paint(Z, X, Y, alone(COLUMN, lastRow + 3))!;
    expect(pixel(above, COLUMN * 12 - X * TILE + 5, TILE - 1)[3]).toBe(255);
  });

  it('lights a column the same in both tiles that show it', () => {
    // Its foot is in the lower tile, in the shade of a taller one to its west.
    const row = Math.floor(((Y + 1) * TILE) / 12) + 2;
    const step = (c: number, r: number) =>
      r === row && c === COLUMN ? 16 : r >= row && c === COLUMN - 1 ? 24 : 0;
    const x = COLUMN * 12 - X * TILE + 5;
    const upper = pixel(paint(Z, X, Y, step)!, x, TILE - 1);
    const lower = pixel(paint(Z, X, Y + 1, step)!, x, 0);
    for (let q = 0; q < 3; q++)
      expect(Math.abs(upper[q] - lower[q])).toBeLessThan(6);
  });

  it('uses the colours of the theme', () => {
    const top = (palette: HabitatPalette) => {
      const tile = paint(Z, X, Y, alone(COLUMN, ROW), palette)!;
      const x = COLUMN * 12 - X * TILE + 5;
      return pixel(tile, x, (ROW + 1) * 12 - Y * TILE - 110)[0];
    };
    expect(top('ember')).toBeLessThan(90);
    expect(top('night')).toBeGreaterThan(200);
  });

  it('knows the pieces of every zoom', () => {
    for (let z = 3; z <= 9; z++) {
      const n = 2 ** (z - 9);
      const pieces = piecesFor(z, Math.floor(X * n), Math.floor(Y * n));
      expect(pieces.length).toBeGreaterThan(0);
      expect(pieces.length).toBeLessThanOrEqual(9);
    }
  });
});
