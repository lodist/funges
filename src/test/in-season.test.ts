import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isMapSpecies, SPECIES_DATA } from '@/data/species';
import { SPECTACLES } from '@/lib/bloom';
import { setForecastFraction } from '@/lib/forecast';
import {
  fetchInSeasonLists,
  IN_SEASON_CODE,
  inSeasonLayerId,
} from '@/lib/in-season';
import { layerRegion } from '@/store/mapStore';

const regions = { NE: { species: ['oyster-mushroom', 'rose_hips'] } };
const answer = (body: unknown, ok = true) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body }))
  );

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the lists of what is in season', () => {
  it("are tonight's, and the last ones seen without a connection", async () => {
    answer({ updated_at: '2027-01-02T00:00:00Z', regions });
    expect(await fetchInSeasonLists()).toEqual(regions);

    answer({}, false);
    expect(await fetchInSeasonLists()).toEqual(regions);
  });

  it('are none where a first visit gets no answer, or not the lists', async () => {
    answer({}, false);
    expect(await fetchInSeasonLists()).toBeNull();
    answer({ regions: { NE: { species: 'oyster-mushroom' } } });
    expect(await fetchInSeasonLists()).toBeNull();
  });
});

describe('the in season view', () => {
  it('can be linked to like a species', () => {
    expect(isMapSpecies(IN_SEASON_CODE)).toBe(true);
  });

  // The store takes any layer id starting with the selected code for its layer.
  it('has layers no species or spectacle can be taken for', () => {
    const id = inSeasonLayerId('ne');
    const codes = [
      ...SPECIES_DATA.map(species => species.id),
      ...SPECTACLES.map(spectacle => spectacle.code),
    ];
    expect(codes.filter(code => id.startsWith(code))).toEqual([]);
    expect(codes.filter(code => code.startsWith(IN_SEASON_CODE))).toEqual([]);
    expect(layerRegion(id)).toBe('ne');
  });

  it('takes the best score of the day among its species', () => {
    const [, , value] = setForecastFraction(
      ['interpolate', ['linear'], null, 0, '#fff'],
      ['a', 'b'],
      0.5
    ) as [string, unknown, unknown[]];
    expect(value.slice(0, 2)).toEqual(['max', 0]);
    expect(value).toHaveLength(4);
    expect(JSON.stringify(value[3])).toContain('b_score_d6');
  });
});
