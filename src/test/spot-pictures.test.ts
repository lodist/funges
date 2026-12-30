import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RELIEF_TILES, reliefTiles } from '@/lib/relief';
import { backInMonth, monthInDate } from '@/lib/seasons';
import { groupSpots } from '@/lib/spot-groups';

describe('spots on their map', () => {
  it('puts spots too close to tell apart in one place, the first in front', () => {
    const at = (id: string, x: number) => ({ id, x, y: 0 });
    expect(groupSpots([at('a', 0), at('b', 100), at('c', 30)], 40)).toEqual([
      ['a', 'c'],
      ['b'],
    ]);
    expect(groupSpots([], 40)).toEqual([]);
  });
});

describe('the relief around a spot', () => {
  it('reads the tiles the map styles shade the land with', () => {
    for (const style of readdirSync('public').filter(name =>
      /^funges_style.*\.json$/.test(name)
    ))
      expect(readFileSync(`public/${style}`, 'utf8'), style).toContain(
        `"pmtiles://${RELIEF_TILES}"`
      );
  });

  it('covers the whole picture, the spot above the name', () => {
    const [width, height, size] = [960, 720, 512];
    const tiles = reliefTiles(46.17, 8.95, width, height, 2);
    const left = Math.min(...tiles.map(tile => tile.left));
    const top = Math.min(...tiles.map(tile => tile.top));
    expect(left).toBeLessThanOrEqual(0);
    expect(top).toBeLessThanOrEqual(0);
    expect(left).toBeGreaterThan(-size);
    expect(top).toBeGreaterThan(-size);
    expect(Math.max(...tiles.map(tile => tile.left + size))).toBeGreaterThan(
      width - 1
    );
    expect(Math.max(...tiles.map(tile => tile.top + size))).toBeGreaterThan(
      height - 1
    );
    // The tile that holds the spot (z10) lies under the pin.
    const own = tiles.find(tile => tile.column === 537 && tile.row === 363)!;
    expect(own.left).toBeLessThanOrEqual(width / 2);
    expect(own.left + size).toBeGreaterThan(width / 2);
    expect(own.top).toBeLessThanOrEqual(height * 0.38);
    expect(own.top + size).toBeGreaterThan(height * 0.38);
  });
});

describe('when a season comes back', () => {
  it('finds the next month in season, half a year on in the south', () => {
    const december = new Date(2026, 11, 30);
    expect(backInMonth(['fall'], december)).toBe(8);
    expect(backInMonth(['fall'], december, true)).toBe(2);
    expect(backInMonth(['spring', 'fall'], december)).toBe(2);
    expect(backInMonth([], december)).toBeNull();
  });

  it('declines the month where a language does', () => {
    expect(monthInDate(2, 'en')).toBe('March');
    expect(monthInDate(2, 'pl')).toBe('marca');
    expect(monthInDate(2, 'ru')).toBe('марта');
    expect(monthInDate(2, 'es')).toBe('marzo');
  });
});
