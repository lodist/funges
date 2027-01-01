import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type Position,
  SHEETS,
  blendViews,
  boxOf,
  crowdedLabels,
  fitBox,
  joinBoxes,
  onSheet,
  outerRings,
  pathOf,
  readingColour,
  readingStrength,
} from '@/lib/region-map';
import { ZONE_SHAPES } from '@/lib/zone-shapes';

const strings = JSON.parse(
  readFileSync('src/i18n/locales/en/common.json', 'utf8')
) as { data: { zones: Record<string, string> } };

/** Even-odd: whether a point is inside any of the rings. */
const inside = ([x, y]: Position, rings: Position[][]) =>
  rings.some(ring =>
    ring.reduce((is, [ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax
        ? !is
        : is;
    }, false)
  );

describe('the regions on the map', () => {
  it('has shapes for every region file, each zone named', () => {
    expect(Object.keys(ZONE_SHAPES).sort()).toEqual(Object.keys(SHEETS).sort());
    for (const zones of Object.values(ZONE_SHAPES))
      for (const zone of Object.keys(zones))
        expect(strings.data.zones, zone).toHaveProperty(zone);
  });

  it('puts every name inside its region', () => {
    for (const zones of Object.values(ZONE_SHAPES))
      for (const [zone, { at, geometry }] of Object.entries(zones))
        expect(inside(at, outerRings(geometry)), zone).toBe(true);
  });
});

describe('the sheet', () => {
  const square: Position[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
    [0, 0],
  ];
  it('grows southwards and narrows by the latitude', () => {
    const [x, y] = onSheet(SHEETS.NE, [10, 50]);
    expect(x).toBeCloseTo(10 * Math.cos((52 * Math.PI) / 180));
    expect(y).toBe(-50);
    expect(SHEETS.NE).toBe(SHEETS.SE); // one sheet: the view glides between them
  });

  it('draws rings as closed paths and boxes them', () => {
    expect(pathOf(SHEETS.USE, [square])).toMatch(/^M0\.000 .*Z$/);
    const [x0, y0, x1, y1] = boxOf(SHEETS.USE, [square]);
    expect([x0, y0]).toEqual([0, -10]);
    expect(y1).toBeCloseTo(0);
    expect(x1).toBeGreaterThan(7);
    expect(
      joinBoxes([
        [0, 0, 1, 1],
        [-2, 0, 0, 5],
      ])
    ).toEqual([-2, 0, 1, 5]);
  });

  it('fits a box with its margin and glides by ratio', () => {
    const view = fitBox([0, 0, 10, 5], 220, 220, 10);
    expect(view).toEqual({ x: 5, y: 2.5, scale: 20 });
    const half = blendViews(view, { x: 15, y: 2.5, scale: 80 }, 0.5);
    expect(half).toEqual({ x: 10, y: 2.5, scale: 40 });
  });
});

describe('the outline of a reading', () => {
  it('shines with the rain and stays dim without it', () => {
    expect(readingStrength('rain', 0)).toBe(0);
    expect(readingStrength('rain', undefined)).toBe(0);
    expect(readingStrength('rain', 40)).toBe(1);
    expect(readingStrength('rain', 2)).toBeLessThan(readingStrength('rain', 8));
    expect(readingColour('rain', 0)).not.toBe(readingColour('rain', 10));
  });

  it('turns from cold to hot over the middle', () => {
    expect(readingColour('temperature', -5)).toMatch(/ 245\)$/);
    expect(readingColour('temperature', 25)).toMatch(/ 55\)$/);
    expect(readingStrength('temperature', 10)).toBe(0);
  });
});

describe('names on the map', () => {
  const label = (id: string, x: number, rank: number) => ({
    id,
    x,
    y: 0,
    width: 40,
    height: 20,
    rank,
  });

  it('give way to a larger region where they would cover each other', () => {
    const names = [label('small', 10, 1), label('large', 0, 5)];
    expect([...crowdedLabels(names)]).toEqual(['small']);
  });

  it('all stand where there is room', () => {
    expect(crowdedLabels([label('a', 0, 1), label('b', 40, 2)]).size).toBe(0);
  });
});
