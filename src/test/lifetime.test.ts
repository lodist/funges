import { describe, expect, it } from 'vitest';
import {
  FIRST_YEAR,
  LAST_YEAR,
  type LifetimeTile,
  type LifetimeTown,
  anomaly,
  decadeLabel,
  findTown,
  frostAnomaly,
  frostSince,
  heroRow,
  mushroomRows,
  mushroomSummary,
  mushroomVerdict,
  onTime,
  ordinal,
  sinceRows,
  springRows,
  tileOf,
  verdict,
  windowYears,
} from '@/lib/lifetime';

const YEARS = LAST_YEAR - FIRST_YEAR + 1;
/** A series from FIRST_YEAR: `base` every year, `bumps` on some. */
const series = (base: number, bumps: Record<number, number> = {}) =>
  Array.from({ length: YEARS }, (_, i) => bumps[FIRST_YEAR + i] ?? base);

const town = (over: Partial<LifetimeTown> = {}): LifetimeTown => ({
  lat: 51.317,
  lon: 9.5,
  k: 'EU',
  c: 7,
  p: {
    hazel: series(50, { 1985: 74 }),
    cherry: series(110, { 1985: 119 }),
    chestnut: series(110),
    elder: series(150, { 1985: 151 }),
  },
  f: series(100, { 1985: 110 }),
  ...over,
});

describe('tiles', () => {
  it('finds the same z8 tile as the build (lifetime_build.py tile_of)', () => {
    expect(tileOf(51.3, 9.5)).toEqual([134, 85]); // Kassel
  });

  it('matches a picked town to the nearest built one within 10 km', () => {
    const near = town({ lat: 51.32, lon: 9.49 });
    const far = town({ lat: 51.6, lon: 9.49 });
    const tile: LifetimeTile = { towns: [far, near], cells: {} };
    expect(findTown(tile, 51.31, 9.49)).toBe(near);
    expect(findTown(tile, 48.0, 9.49)).toBeNull();
    expect(findTown(null, 51.31, 9.49)).toBeNull();
  });
});

describe('the spring of a birth year', () => {
  it('sets a year against the 31 around it, within the data', () => {
    expect(windowYears(1985)).toEqual([1970, 2000]);
    expect(windowYears(1955)).toEqual([1951, 1970]);
    expect(windowYears(2015)).toEqual([2000, 2021]);
  });

  it('is the year against the mean of its window, and how many it beat', () => {
    const a = anomaly(series(50, { 1985: 74 }), 1985)!;
    expect(a.days).toBeCloseTo(24 - 24 / 31, 5);
    expect(a.others).toBe(30);
    expect(a.beyond).toBe(30);
  });

  it('leaves out a frost that only some springs had', () => {
    const some = series(0, { 1985: 100, 1986: 90 });
    expect(frostAnomaly(some, 1985)).toBeNull();
    expect(frostAnomaly(series(100, { 1985: 110 }), 1985)!.days).toBeCloseTo(
      10 - 10 / 31,
      5
    );
    expect(frostAnomaly(series(100, { 1985: 0 }), 1985)).toBeNull();
  });

  it('calls a spring late, early, on time or mixed from its plants', () => {
    const rows = springRows(town(), 1985);
    expect(rows.map(r => r.event)).toEqual([
      'hazel',
      'cherry',
      'chestnut',
      'elder',
    ]);
    expect(verdict(rows)).toBe('late'); // Kassel 1985: 24, 9, 0, 1
    expect(heroRow(rows).event).toBe('hazel');
    expect(onTime(rows[2].days)).toBe(true);
    const boston = [-5, -4, -2].map(days => ({
      ...rows[0],
      days,
    }));
    expect(verdict(boston)).toBe('fewEarly');
    expect(verdict([-8, 9, 0].map(days => ({ ...rows[0], days })))).toBe(
      'mixed'
    );
    expect(verdict([1, -2, 2].map(days => ({ ...rows[0], days })))).toBe(
      'onTime'
    );
  });
});

describe('mushroom years', () => {
  const tile: LifetimeTile = {
    towns: [],
    cells: {
      '7': {
        mushroom: series(100, { 1985: 60, 1990: 40, 1991: 50, 1992: 55 }),
        chant: series(100, { 1985: 140 }),
        parasol: series(100),
        winter_chant: series(100, { 1985: 10 }),
        morel: series(100, { 1985: 101 }),
      },
    },
  };

  it('shows porcini and the chanterelle, then the two that stood out most', () => {
    const rows = mushroomRows(tile, town(), 1985);
    expect(rows.map(r => r.species)).toEqual([
      'mushroom',
      'chant',
      'winter_chant',
      'morel',
    ]);
    expect(rows[0].years).toHaveLength(31);
    expect(rows[0].rank).toBe(28); // 4th worst of 31
    expect(rows[2].years.find(y => y.year === 1985)!.bar).toBe(-1);
  });

  it('says the rank as the page does', () => {
    const [porcini, chant, winter] = mushroomRows(tile, town(), 1985);
    expect(mushroomVerdict(porcini)).toEqual({
      kind: 'worst',
      place: 4,
      years: 31,
    });
    expect(mushroomVerdict(chant)).toEqual({
      kind: 'best',
      place: 1,
      years: 31,
    });
    expect(mushroomVerdict({ ...winter, rank: 16 })).toEqual({
      kind: 'ordinary',
      years: 31,
    });
    expect(mushroomSummary([porcini, winter])).toBe('poor');
    // Kassel 1985: one good year against three poor ones is a poor year.
    expect(
      mushroomSummary([porcini, chant, winter, { ...winter, rank: 29 }])
    ).toBe('poor');
  });
});

describe('since then', () => {
  it('takes what people wrote down where five or more did', () => {
    const shift: [number, number, number] = [11, 654, 369];
    const t = town({
      o: {
        hazel: Array.from({ length: 47 }, () => shift),
        frost: Array.from({ length: 47 }, () => [19, 1215, 1263]),
      },
    });
    const { from, rows } = sinceRows(t, 1985);
    expect(from).toBe('records');
    expect(rows).toEqual([
      { event: 'hazel', days: -28.5, then: 65.4, now: 36.9, count: 11 },
    ]);
    expect(frostSince(t, 1985)).toEqual({ days: 4.8, count: 19 });
  });

  it('else the weather, only for the events whose shift held', () => {
    const p = {
      hazel: series(60, { 2015: 40 }),
      cherry: series(110),
      chestnut: series(110),
      elder: series(150),
    };
    for (let y = 2012; y <= 2021; y++) p.cherry[y - FIRST_YEAR] = 100;
    const { from, rows } = sinceRows(town({ p }), 1985);
    expect(from).toBe('weather');
    expect(rows).toEqual([
      { event: 'cherry', days: -10 },
      { event: 'elder', days: 0 },
    ]);
  });

  it('has nothing to say outside 1956-2002', () => {
    expect(sinceRows(town(), 1953).rows).toEqual([]);
    expect(sinceRows(town(), 2005).rows).toEqual([]);
    expect(frostSince(town(), 2010)).toBeNull();
  });
});

describe('words', () => {
  it('writes a decade and an ordinal per language', () => {
    expect(decadeLabel([1980, 1989])).toBe('1980–89');
    expect(decadeLabel([1995, 2004])).toBe('1995–2004');
    expect(
      ['en', 'de', 'fr', 'es', 'it', 'pl'].map(l => ordinal(4, l))
    ).toEqual(['4th', '4.', '4e', '4.º', '4°', '4.']);
    expect([1, 2, 3, 11, 12, 22].map(n => ordinal(n, 'en'))).toEqual([
      '1st',
      '2nd',
      '3rd',
      '11th',
      '12th',
      '22nd',
    ]);
    expect(ordinal(1, 'fr')).toBe('1er');
  });
});
