/**
 * When a species is in season for a reader: from real finds where the season
 * atlas has a curve for their part of the world, else from the one or two words
 * its manifest gives it ("fall"). Every page asks here, so a plate in a list and
 * the page behind it can't name different months.
 */
import {
  getSpeciesById,
  type ForecastRegion,
  type Species,
} from '@/data/species';
import {
  CONTINENT_PLACE,
  IN_SEASON,
  MONTH_MID_DOY,
  RARE_RECORDS,
  dayOfYear,
  inWindow,
  seasonWindows,
} from './season-atlas';
import type { AtlasCurves } from './season-atlas-files';
import {
  type DaySpan,
  MONTH_FIRST_DAY,
  daySpans,
  daysFrom,
  inSpan,
} from './season-year';
import {
  monthSpans,
  nextSeason,
  previousSeason,
  seasonMonths,
  seasonOf,
  southern,
  speciesSeasons,
  type SeasonPlace,
} from './seasons';

export interface SpeciesSeason {
  /** The atlas place it was measured in; null for the calendar's months. */
  place: string | null;
  /** First and last month (0-based) of each run in season. */
  windows: [number, number][];
  /** The same by the day. */
  spans: DaySpan[];
  /** First and last month it is at its best, where that is known. */
  best?: [number, number];
}

export type Grown = Pick<
  Species,
  'id' | 'season' | 'seasonMonths' | 'forecastRegions' | 'compositeOf'
>;

/** The atlas place that is each forecast region's continent. */
const REGION_PLACE: Record<ForecastRegion, string> = {
  NE: CONTINENT_PLACE.EU,
  SE: CONTINENT_PLACE.EU,
  USE: CONTINENT_PLACE.US,
  USW: CONTINENT_PLACE.US,
  ANZ: CONTINENT_PLACE.ANZ,
  RU: CONTINENT_PLACE.RU,
};
/** Overseas from every country with season pages in its own language. */
const OVERSEAS: readonly ForecastRegion[] = ['USE', 'USW', 'ANZ'];

/** Measured in the one of `places` with the most finds; null where the species
 *  is hardly ever seen in any of them. */
function measured(
  id: string,
  curves: AtlasCurves,
  places: readonly string[]
): SpeciesSeason | null {
  let best: string | null = null;
  let most = RARE_RECORDS - 1;
  for (const place of places) {
    const records = curves[place]?.[id]?.records ?? 0;
    if (records > most) [best, most] = [place, records];
  }
  if (best === null) return null;
  const { curve } = curves[best][id];
  return {
    place: best,
    windows: seasonWindows(curve, IN_SEASON),
    spans: daySpans(curve),
  };
}

function calendar(
  { season, seasonMonths }: Grown,
  south: boolean
): SpeciesSeason {
  const here = (month: number) => (month - 1 + (south ? 6 : 0)) % 12;
  const windows: [number, number][] = seasonMonths
    ? [[here(seasonMonths.from), here(seasonMonths.to)]]
    : monthSpans(speciesSeasons(season), south);
  const [first, last] = seasonMonths?.best ?? [];
  return {
    place: null,
    windows,
    ...(first && last ? { best: [here(first), here(last)] } : {}),
    spans: windows.map(([from, to]) => [
      MONTH_FIRST_DAY[from],
      MONTH_FIRST_DAY[to + 1] - 1,
    ]),
  };
}

/** A layer of several species ("Boletus") is in season with any of them that
 *  grows in the region; null for a species of its own. */
function members(
  { compositeOf }: Grown,
  region: ForecastRegion | undefined,
  seasonOfMember: (member: Grown) => SpeciesSeason
): SpeciesSeason | null {
  const seasons = (compositeOf ?? []).flatMap(id => {
    const member = getSpeciesById(id);
    return member && (!region || member.forecastRegions?.includes(region))
      ? [seasonOfMember(member)]
      : [];
  });
  if (!seasons.length) return null;
  const months = Array.from({ length: 12 }, (_, month) =>
    Number(seasons.some(s => s.windows.some(w => inWindow(w, month))))
  );
  return {
    place: null,
    windows: seasonWindows(months),
    spans: seasons.flatMap(s => s.spans),
  };
}

/**
 * A species' season for a reader: in their language's own country (`home`),
 * unless they are overseas, else on their continent. One that doesn't grow
 * there is measured where most of it is found.
 */
export function readerSeason(
  species: Grown,
  curves: AtlasCurves | undefined,
  region: ForecastRegion | undefined,
  home: readonly string[] = []
): SpeciesSeason {
  const { id, forecastRegions } = species;
  const away = region && forecastRegions && !forecastRegions.includes(region);
  return (
    members(species, region, s => readerSeason(s, curves, region, home)) ||
    (curves &&
      ((region && OVERSEAS.includes(region)
        ? null
        : measured(id, curves, home)) ??
        (region && measured(id, curves, [REGION_PLACE[region]])) ??
        (!region || away
          ? measured(id, curves, Object.keys(curves))
          : null))) ||
    calendar(species, southern(region, forecastRegions))
  );
}

/** A species' season at a spot, in the region whose map covers it. */
export function spotSeason(
  species: Grown,
  curves: AtlasCurves | undefined,
  region: ForecastRegion | undefined,
  south: boolean
): SpeciesSeason {
  return (
    members(species, region, s => spotSeason(s, curves, region, south)) ||
    (curves &&
      region &&
      measured(species.id, curves, [REGION_PLACE[region]])) ||
    calendar(species, south)
  );
}

export const inSeason = ({ spans }: SpeciesSeason, today: Date): boolean =>
  spans.some(span => inSpan(span, dayOfYear(today)));

/** Where a season sits from today: on by the day; else, by the months it is
 *  named with, back by the end of the next season of the year, over since the
 *  start of the last one, or further off. */
export function seasonPlace(
  season: SpeciesSeason,
  today: Date,
  south = false
): SeasonPlace {
  if (inSeason(season, today)) return 'now';
  const day = dayOfYear(today);
  const now = seasonOf(today, south);
  const [, nextEnd] = seasonMonths(nextSeason(now), south);
  const [lastStart] = seasonMonths(previousSeason(now), south);
  const ahead = daysFrom(day, MONTH_FIRST_DAY[nextEnd + 1] - 1);
  const back = daysFrom(MONTH_FIRST_DAY[lastStart], day);
  const mid = (month: number) => MONTH_MID_DOY[month];
  if (season.windows.some(([from]) => daysFrom(day, mid(from)) <= ahead))
    return 'next';
  if (season.windows.some(([, to]) => daysFrom(mid(to), day) <= back))
    return 'before';
  return 'later';
}

/** Whether any of its months lie in the next season of the year. */
export function inNextSeason(
  { windows }: SpeciesSeason,
  today: Date,
  south = false
): boolean {
  const [first] = seasonMonths(nextSeason(seasonOf(today, south)), south);
  return [0, 1, 2].some(i =>
    windows.some(window => inWindow(window, (first + i) % 12))
  );
}
