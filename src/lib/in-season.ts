/**
 * What the map opens with: every place painted by the best of up to five
 * mushrooms, berries and nuts that are good right now around there. The list is
 * made every night, one per region (scripts/in_season.py → data/in_season.json);
 * the forecast's tiles already carry every species' score.
 */
import type { ForecastRegion } from '@/data/species';

/** Its map code: `?species=`, and layer ids `<code>_<region>`. */
export const IN_SEASON_CODE = 'in-season';
export const inSeasonLayerId = (region: string) =>
  `${IN_SEASON_CODE}_${region}`;

export interface InSeasonList {
  /** Good in the most places first. */
  species: string[];
  /** None is good in many places: these are the best there are. */
  few?: boolean;
}

export type InSeasonLists = Partial<Record<ForecastRegion, InSeasonList>>;

const LISTS_URL = `${import.meta.env.BASE_URL}data/in_season.json`;
// The service worker keeps data files for a day; a downloaded map lasts a week.
const LISTS_KEY = 'inSeasonLists';

const isLists = (value: unknown): value is InSeasonLists =>
  typeof value === 'object' &&
  value !== null &&
  Object.values(value).every(
    list =>
      Array.isArray(list?.species) &&
      list.species.every((id: unknown) => typeof id === 'string')
  );

function savedLists(): InSeasonLists | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LISTS_KEY) ?? '');
    return isLists(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** Tonight's lists, or the last ones seen where they can't be had; null for
 *  neither. */
export async function fetchInSeasonLists(): Promise<InSeasonLists | null> {
  try {
    const response = await fetch(LISTS_URL);
    if (!response.ok) throw new Error(String(response.status));
    const { regions } = (await response.json()) as { regions?: unknown };
    if (!isLists(regions)) throw new Error('not the lists');
    try {
      localStorage.setItem(LISTS_KEY, JSON.stringify(regions));
    } catch {
      // No room to keep them: they are fetched again next time.
    }
    return regions;
  } catch (error) {
    console.warn('What is in season could not be loaded:', error);
    return savedLists();
  }
}
