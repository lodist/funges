import { describe, expect, it } from 'vitest';
import { SPECIES_DATA, type ForecastRegion } from '@/data/species';
import { windowsLabel, type Say } from '@/lib/season-atlas';
import type { AtlasCurves } from '@/lib/season-atlas-files';
import {
  inNextSeason,
  inSeason,
  readerSeason,
  seasonPlace,
  spotSeason,
} from '@/lib/species-season';

/** A curve from its months: { 8: 1 } is September at the peak, the rest 0. */
const at = (records: number, months: Record<number, number>) => ({
  records,
  curve: Array.from({ length: 12 }, (_, m) => months[m] ?? 0),
});
const SUMMER = { 6: 1, 7: 1 };
const AUTUMN = { 8: 1, 9: 1, 10: 1 };
const say: Say = key => key;
const months = (season: { windows: [number, number][] }) =>
  windowsLabel(season.windows, 'en', say);

const cap = {
  id: 'cap',
  season: 'fall',
  forecastRegions: ['NE', 'SE', 'ANZ'] as ForecastRegion[],
};
const curves: AtlasCurves = {
  europe: { cap: at(900, AUTUMN) },
  germany: { cap: at(300, { 9: 1 }) },
  austria: { cap: at(20, SUMMER) },
  'united-states': { cap: at(5000, SUMMER) },
  'australia-and-new-zealand': { cap: at(200, { 3: 1, 4: 1, 5: 1, 6: 0.6 }) },
};

describe('whose season a reader is told', () => {
  it('is measured on their continent, not taken from the catalog', () => {
    const anz = readerSeason(cap, curves, 'ANZ');
    expect(anz.place).toBe('australia-and-new-zealand');
    expect(months(anz)).toBe('Apr–Jul');
    expect(readerSeason(cap, curves, 'SE').place).toBe('europe');
  });

  it("is their language's own country's, unless they are overseas", () => {
    const home = ['austria', 'germany'];
    expect(readerSeason(cap, curves, 'NE', home).place).toBe('germany');
    expect(readerSeason(cap, curves, 'ANZ', home).place).toBe(
      'australia-and-new-zealand'
    );
  });

  it('is measured where most of it is found if it grows elsewhere, or before we know where they are', () => {
    expect(readerSeason(cap, curves, 'USE').place).toBe('united-states');
    const only = { europe: curves.europe };
    expect(readerSeason(cap, only, 'USE').place).toBe('europe');
    expect(readerSeason(cap, curves, undefined).place).toBe('united-states');
  });

  it("is the calendar's where it grows but is hardly ever seen", () => {
    const rare = {
      ...curves,
      'australia-and-new-zealand': { cap: at(9, AUTUMN) },
    };
    const season = readerSeason(cap, rare, 'ANZ');
    expect(season.place).toBeNull();
    expect(months(season)).toBe('Mar–May'); // the south's autumn
    expect(months(readerSeason(cap, undefined, 'NE'))).toBe('Sep–Nov');
  });

  it("at a spot, is its own continent's or the calendar's", () => {
    expect(spotSeason(cap, curves, 'ANZ', true).place).toBe(
      'australia-and-new-zealand'
    );
    // No map covers it, or nobody found one there: never another continent's.
    expect(months(spotSeason(cap, curves, undefined, true))).toBe('Mar–May');
    expect(months(spotSeason(cap, curves, 'RU', false))).toBe('Sep–Nov');
  });
});

describe('where a season sits from today', () => {
  const placed = (
    curve: Record<number, number>,
    [month, day]: [number, number],
    south = false
  ) =>
    seasonPlace(
      readerSeason(cap, { europe: { cap: at(99, curve) } }, 'NE'),
      new Date(2027, month - 1, day),
      south
    );

  it('goes by the day, not by the three months around it', () => {
    // From 31 August, though it is named Sep–Oct.
    const early = { 8: 1, 9: 1 };
    expect(placed(early, [9, 20])).toBe('now');
    expect(placed(early, [11, 20])).toBe('before'); // over, though still autumn
    expect(placed(early, [8, 1])).toBe('next');
    expect(placed(early, [3, 15])).toBe('later'); // not summer's
    // May alone: in March it is still to come, though spring has begun.
    expect(placed({ 4: 1 }, [3, 5])).toBe('next');
  });

  it('reads over New Year and in the south', () => {
    expect(placed({ 11: 1, 0: 1 }, [1, 5])).toBe('now');
    expect(placed({ 11: 1, 0: 1 }, [3, 5])).toBe('before');
    expect(placed({ 2: 1 }, [1, 5], true)).toBe('next'); // March, its autumn
  });

  it('keeps the catalog seasons whole', () => {
    const on = (day: Date) =>
      seasonPlace(readerSeason(cap, undefined, 'NE'), day);
    expect(on(new Date(2026, 8, 1))).toBe('now');
    expect(on(new Date(2026, 10, 30))).toBe('now');
    expect(on(new Date(2026, 11, 1))).toBe('before');
    expect(on(new Date(2026, 5, 1))).toBe('next');
    expect(on(new Date(2026, 4, 31))).toBe('later');
  });

  it('says what carries on into the next season by the months it names', () => {
    const autumn = readerSeason(cap, curves, 'NE');
    expect(inNextSeason(autumn, new Date(2026, 6, 1))).toBe(true);
    expect(inNextSeason(autumn, new Date(2026, 9, 1))).toBe(false);
  });
});

// What the species page, the lists and My spots say. A few of the real curves of
// 1 Jan 2027: the PR checks run without public/season-atlas.
describe('the real seasons', () => {
  const real = (records: number, ...months: number[]) => ({
    records,
    curve: months.map(value => value / 100),
  });
  const curves: AtlasCurves = {
    'australia-and-new-zealand': {
      saffron_milk_cap: real(2139, 2, 4, 15, 60, 100, 95, 52, 3, 3, 4, 4, 5),
    },
    europe: {
      saffron_milk_cap: real(32423, 12, 2, 0, 7, 1, 7, 23, 71, 100, 97, 81, 37),
      mushroom: real(46026, 1, 0, 0, 3, 2, 14, 44, 83, 100, 66, 30, 6),
      chant: real(52267, 11, 2, 4, 10, 12, 68, 100, 88, 58, 37, 27, 15),
      black_chant: real(8813, 19, 7, 3, 12, 0, 10, 32, 94, 100, 86, 55, 28),
      winter_chant: real(18699, 25, 7, 3, 11, 1, 4, 8, 41, 89, 100, 97, 55),
    },
  };
  const species = (id: string) => SPECIES_DATA.find(s => s.id === id)!;

  it('has saffron milk cap from April in Australia and New Zealand', () => {
    const season = readerSeason(species('saffron_milk_cap'), curves, 'ANZ');
    expect(months(season)).toBe('Apr–Jul');
    expect(inSeason(season, new Date(2027, 2, 15))).toBe(false); // mid-March
    expect(inSeason(season, new Date(2027, 5, 15))).toBe(true);
  });

  it('has a layer of several species in season with any of them', () => {
    const told = (id: string, region: ForecastRegion) =>
      months(readerSeason(species(id), curves, region));
    // Porcini alone grows there.
    expect(told('boletus', 'ANZ')).toBe(told('mushroom', 'ANZ'));
    // From the first golden chanterelle to the last winter chanterelle.
    const all = readerSeason(species('cantharellus'), curves, 'NE');
    expect(months(all)).toBe('Jun–Dec');
    expect(inSeason(all, new Date(2027, 11, 5))).toBe(true);
    expect(months(spotSeason(species('boletus'), curves, 'ANZ', true))).toBe(
      told('mushroom', 'ANZ')
    );
  });

  it('gives every species a season in every region', () => {
    for (const s of SPECIES_DATA)
      for (const region of ['NE', 'USW', 'ANZ', 'RU'] as const)
        expect(
          readerSeason(s, curves, region).windows.length,
          `${s.id} ${region}`
        ).toBeGreaterThan(0);
  });
});

describe('a season given by month', () => {
  const hips = {
    ...cap,
    season: 'fall-winter',
    forecastRegions: ['NE', 'SE', 'USE', 'ANZ', 'RU'] as ForecastRegion[],
    seasonMonths: {
      NE: [9, 10, 11],
      SE: [9, 10, 11, 12, 1],
      ANZ: [3, 4, 5, 6, 7],
    },
    bestMonths: { SE: [10, 11], ANZ: [4, 5] },
  };
  const at = (region?: ForecastRegion) =>
    months(readerSeason(hips, undefined, region));

  it('names the months of the region, and the best of them', () => {
    expect(at('NE')).toBe('Sep–Nov');
    expect(at('SE')).toBe('Sep–Jan');
    expect(at('ANZ')).toBe('Mar–Jul');
    expect(readerSeason(hips, undefined, 'SE').best).toEqual([9, 10]);
    expect(spotSeason(hips, undefined, 'ANZ', true).best).toEqual([3, 4]);
    expect(readerSeason(hips, undefined, 'NE').best).toBeUndefined();
  });

  it("reads Russia's from North Europe", () => {
    expect(at('RU')).toBe('Sep–Nov');
  });

  it('keeps the words where it grows but has no months', () => {
    expect(at('USE')).toBe('Sep–Feb');
  });

  it('takes the first region given where it does not grow, or for none', () => {
    expect(at('USW')).toBe('Sep–Nov');
    expect(at()).toBe('Sep–Nov');
  });

  it("turns half a year for a spot in the south outside the forecast's map", () => {
    expect(months(spotSeason(hips, undefined, undefined, true))).toBe(
      'Mar–Jul'
    );
    const { ANZ: _, ...north } = hips.seasonMonths;
    const europe = { ...hips, seasonMonths: north };
    expect(months(spotSeason(europe, undefined, undefined, true))).toBe(
      'Mar–May'
    );
  });

  it('is on in early January and over in February', () => {
    const season = readerSeason(hips, undefined, 'SE');
    expect(inSeason(season, new Date(2027, 0, 2))).toBe(true);
    expect(inSeason(season, new Date(2027, 1, 2))).toBe(false);
  });

  it('shows two runs as two', () => {
    const sorrel = { ...cap, seasonMonths: { NE: [3, 4, 5, 6, 9, 10, 11] } };
    expect(months(readerSeason(sorrel, undefined, 'NE'))).toBe(
      'Mar–Jun, Sep–Nov'
    );
  });

  it('gives way to a measured curve', () => {
    const season = readerSeason(hips, curves, 'NE');
    expect(months(season)).toBe('Sep–Nov');
    expect(season.place).toBe('europe');
    expect(season.best).toBeUndefined();
  });
});
