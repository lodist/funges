import { describe, expect, it } from 'vitest';
import {
  monthRange,
  monthSpans,
  seasonOf,
  seasonMonths,
  seasonProgress,
  southern,
  speciesSeasons,
} from '@/lib/seasons';

describe('seasons', () => {
  it('reads the south half a year on', () => {
    expect(seasonOf(new Date(2026, 10, 15), true)).toBe('spring'); // November in Sydney
    expect(seasonOf(new Date(2027, 0, 15), true)).toBe('summer');
    expect(seasonMonths('fall', true)).toEqual([2, 4]); // March-May
    expect(monthSpans(['winter', 'spring'], true)).toEqual([[5, 10]]); // Jun–Nov
    expect(seasonProgress(new Date(2027, 0, 16), true)).toBeCloseTo(0.5, 1);
    expect(southern('ANZ')).toBe(true);
    expect(southern('SE', ['ANZ'])).toBe(true); // a species only there
    expect(southern('SE', ['SE', 'ANZ'])).toBe(false);
  });

  it('maps months to meteorological seasons', () => {
    expect(seasonOf(new Date(2026, 1, 28))).toBe('winter');
    expect(seasonOf(new Date(2026, 2, 1))).toBe('spring');
    expect(seasonOf(new Date(2026, 7, 31))).toBe('summer');
    expect(seasonOf(new Date(2026, 9, 16))).toBe('fall');
    expect(seasonOf(new Date(2026, 11, 1))).toBe('winter');
  });

  it('measures progress through a season, across the new year', () => {
    expect(seasonProgress(new Date(2026, 8, 1))).toBe(0);
    expect(seasonProgress(new Date(2026, 9, 16))).toBeCloseTo(0.5, 1);
    // January 15 is about half-way through the winter that began in December.
    expect(seasonProgress(new Date(2027, 0, 15))).toBeCloseTo(0.5, 1);
  });

  it('reads the catalog season field', () => {
    expect(speciesSeasons('summer-fall')).toEqual(['summer', 'fall']);
    expect(speciesSeasons('fall-winter')).toEqual(['fall', 'winter']);
    expect(speciesSeasons('winter-spring')).toEqual(['winter', 'spring']);
    expect(speciesSeasons('spring-fall')).toEqual(['spring', 'fall']);
    expect(speciesSeasons('summer')).toEqual(['summer']);
    expect(speciesSeasons(undefined)).toEqual([]);
    expect(speciesSeasons('monsoon')).toEqual([]);
  });

  it('names a range of months', () => {
    expect(monthRange([8, 10], 'en')).toBe('Sep–Nov');
  });

  it('joins neighbouring seasons into one span of months', () => {
    expect(monthSpans(['fall', 'winter'])).toEqual([[8, 1]]);
    expect(monthSpans(['spring', 'fall'])).toEqual([
      [2, 4],
      [8, 10],
    ]);
  });
});
