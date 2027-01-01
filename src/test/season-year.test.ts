import { describe, expect, it } from 'vitest';
import { ATLAS_RAMP } from '@/lib/season-atlas';
import {
  YEAR_DAYS,
  daySpans,
  decodeFrames,
  fieldOn,
  fullestMonth,
  inSeasonOn,
  openingDay,
  ownCurves,
  peakDay,
  rampValue,
  seasonRows,
  seasonStatus,
  smooth,
  spanLength,
  spread,
} from '@/lib/season-year';

/** A curve from its months: { 8: 1 } is September at the peak, the rest 0. */
const curve = (months: Record<number, number>) =>
  Array.from({ length: 12 }, (_, m) => months[m] ?? 0);
const AUTUMN = curve({ 7: 0.5, 8: 1, 9: 0.5 });
const WINTER = curve({ 11: 1, 0: 1 });
const ALWAYS = Array<number>(12).fill(1);

describe('a season by the day', () => {
  it('runs from half the peak to half the peak', () => {
    // Mid-August to mid-October.
    expect(daySpans(AUTUMN)).toEqual([[227, 288]]);
    expect(peakDay(AUTUMN)).toBe(258);
  });

  it('goes over New Year in one piece', () => {
    const [span, ...rest] = daySpans(WINTER);
    expect(rest).toEqual([]);
    expect(span[0]).toBeGreaterThan(span[1]);
    expect(spanLength(span)).toBeGreaterThan(50);
    expect(spanLength(span)).toBeLessThan(75);
  });

  it('is the whole year when it never ends, and none when empty', () => {
    expect(daySpans(ALWAYS)).toEqual([[1, YEAR_DAYS]]);
    expect(daySpans(curve({}))).toEqual([]);
  });
});

describe('where the year stands', () => {
  it('counts the days left, today among them', () => {
    expect(seasonStatus(AUTUMN, 288)).toMatchObject({ kind: 'now', days: 1 });
    expect(seasonStatus(AUTUMN, 227)).toMatchObject({ kind: 'now', days: 62 });
  });

  it('counts the days to the next start, over New Year too', () => {
    expect(seasonStatus(AUTUMN, 226)).toMatchObject({ kind: 'next', days: 1 });
    expect(seasonStatus(AUTUMN, 289)).toMatchObject({
      kind: 'next',
      days: YEAR_DAYS - 289 + 227,
    });
    expect(seasonStatus(WINTER, 1)?.kind).toBe('now');
  });

  it('knows a year without an end and a curve without a season', () => {
    expect(seasonStatus(ALWAYS, 100)).toEqual({ kind: 'allYear' });
    expect(seasonStatus(curve({}), 100)).toBeNull();
  });
});

describe('where a playing year opens', () => {
  it('is today in season, and a little before the next one otherwise', () => {
    expect(openingDay(AUTUMN, 258)).toBe(258);
    expect(openingDay(AUTUMN, 359)).toBe(207);
    expect(openingDay(AUTUMN, 220)).toBe(220); // nearly there
    expect(openingDay(ALWAYS, 40)).toBe(40);
  });
});

describe('many seasons', () => {
  const entry = (c: number[], records = 500) => ({ records, curve: c });
  const spring = curve({ 3: 1 });

  it('lists the earliest first', () => {
    const { rows } = seasonRows([
      ['autumn', entry(AUTUMN)],
      ['spring', entry(spring)],
    ]);
    expect(rows.map(r => r.id)).toEqual(['spring', 'autumn']);
  });

  it('counts what is in season', () => {
    const species = { a: entry(AUTUMN), s: entry(spring), w: entry(WINTER) };
    expect(inSeasonOn(species, 258)).toEqual(['a']);
    expect(fullestMonth({ ...species, b: entry(curve({ 8: 1 })) })).toEqual({
      month: 8,
      count: 2,
    });
  });

  it('compares only curves of their own', () => {
    expect(
      ownCurves([
        ['many', entry(AUTUMN, 150)],
        ['few', entry(AUTUMN, 149)],
        ['none', undefined],
      ]).map(([id]) => id)
    ).toEqual(['many']);
  });
});

describe('the map frames', () => {
  const rgb = (hex: string) =>
    [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

  it('reads a value back from its colour', () => {
    ATLAS_RAMP.forEach((hex, i) =>
      expect(rampValue(rgb(hex)[1])).toBeCloseTo(i / (ATLAS_RAMP.length - 1))
    );
    const pixels = new Uint8ClampedArray([
      ...rgb(ATLAS_RAMP[6]),
      255,
      ...rgb(ATLAS_RAMP[0]),
      255,
      0,
      0,
      0,
      0,
    ]);
    expect([...decodeFrames(pixels)]).toEqual([1, 0, NaN]);
  });

  it('blends the two months around a day', () => {
    // One cell a month: only September is lit.
    const frames = Float32Array.from(curve({ 8: 1 }));
    const on = (day: number) => fieldOn(frames, day, new Float32Array(1))[0];
    expect(on(258)).toBe(1);
    expect(on(273)).toBeCloseTo(0.5);
    expect(on(100)).toBe(0);
  });

  it('runs past the coast without touching the land, frame by frame', () => {
    const land = Float32Array.from([1, NaN, NaN, 0, NaN, NaN]); // two 3 × 1 frames
    expect([...spread(land, 3, 1, 1)]).toEqual([1, 1, NaN, 0, 0, NaN]);
    expect([...spread(land, 3, 1, 2)]).toEqual([1, 1, 1, 0, 0, 0]);
  });

  it('smooths a lone cell down and keeps the sea', () => {
    const [left, middle, right, sea] = smooth(
      Float32Array.from([0, 1, 0, NaN]),
      4,
      1
    );
    expect(middle).toBeLessThan(1);
    expect(left).toBeGreaterThan(0);
    expect(right).toBeGreaterThan(0);
    expect(sea).toBeNaN();
  });
});
