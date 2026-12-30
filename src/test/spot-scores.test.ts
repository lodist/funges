import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FORECAST_REGIONS } from '@/lib/forecast';
import {
  bestScore,
  distanceTo,
  FORECAST_TILES,
  regionsAt,
  scoreOf,
  tilePosition,
  todayScores,
  type SpotForecast,
} from '@/lib/spot-scores';
import type { Spot } from '@/lib/spots';

const square = [
  [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
    { x: 0, y: 0 },
  ],
];
const spot = (...ids: (string | undefined)[]): Spot => ({
  id: 'a',
  lat: 46,
  lon: 9,
  name: '',
  note: '',
  species: ids.map(id => (id ? { id, found: [] } : { name: 'x', found: [] })),
  created: 0,
  updated: 0,
});

describe('the forecast at a spot', () => {
  it('reads the files the map draws', () => {
    const styles = readdirSync('public').filter(name =>
      /^funges_style.*\.json$/.test(name)
    );
    expect(styles.length).toBeGreaterThan(0);
    expect(Object.keys(FORECAST_TILES)).toEqual([...FORECAST_REGIONS]);
    for (const style of styles) {
      const source = readFileSync(`public/${style}`, 'utf8');
      for (const url of Object.values(FORECAST_TILES))
        expect(source, style).toContain(`"pmtiles://${url}"`);
    }
  });

  it('finds the tile of a place, and the place in it', () => {
    expect(tilePosition(0, 0)).toEqual({ column: 32, row: 32, x: 0, y: 0 });
    // Bellinzona: 6/33/22.
    expect(tilePosition(46.19, 9.02)).toMatchObject({ column: 33, row: 22 });
  });

  it('measures the distance to a patch, 0 inside, holes left out', () => {
    expect(distanceTo(square, { x: 5, y: 5 })).toBe(0);
    expect(distanceTo(square, { x: 13, y: 14 })).toBe(5);
    const hole = [
      { x: 2, y: 2 },
      { x: 8, y: 2 },
      { x: 8, y: 8 },
      { x: 2, y: 8 },
      { x: 2, y: 2 },
    ];
    expect(distanceTo([...square, hole], { x: 5, y: 5 })).toBe(3);
  });

  it("takes today's scores, not day 6's", () => {
    expect(
      todayScores({ mushroom_score: 7.2, mushroom_score_d6: 3, name: 'x' })
    ).toEqual({ mushroom: 7.2 });
  });

  it('looks in the likeliest region first', () => {
    expect(regionsAt(46.19, 9.02)).toContain('se');
    expect(regionsAt(44, -72)).toEqual(['use', 'usw']);
    expect(regionsAt(44, -123)).toEqual(['usw', 'use']);
    expect(regionsAt(0, -150)).toEqual([]);
  });

  it('scores only listed species, and only where they are forecast', () => {
    const forecast: SpotForecast = { region: 'se', scores: { mushroom: 7.2 } };
    expect(scoreOf('mushroom', forecast)).toBe(7.2);
    // Forecast in the region, not named by the patch: 0 there.
    expect(scoreOf('mushroom', { region: 'se', scores: {} })).toBe(0);
    expect(scoreOf('mushroom', undefined)).toBeNull();
    expect(scoreOf(undefined, forecast)).toBeNull();
    expect(scoreOf('not-a-species', forecast)).toBeNull();
    expect(bestScore(spot(undefined, 'mushroom'), forecast)).toBe(7.2);
    expect(bestScore(spot(undefined), forecast)).toBe(-1);
    expect(bestScore(spot(), forecast)).toBe(-1);
  });
});
