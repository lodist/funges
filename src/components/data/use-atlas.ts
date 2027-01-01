import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { type AtlasPlaceSummary, placeLabel } from '@/lib/season-atlas';
import {
  fetchAtlasCurves,
  fetchAtlasIndex,
  fetchAtlasPlace,
} from '@/lib/season-atlas-files';

/** The atlas place that is each continent's (and Russia's) whole map. */
export const CONTINENT_PLACE = {
  EU: 'europe',
  US: 'united-states',
  ANZ: 'australia-and-new-zealand',
  RU: 'russia',
} as const satisfies Record<AtlasPlaceSummary['continent'], string>;

export const useAtlasIndex = () =>
  useQuery({
    queryKey: ['season-atlas', 'index'],
    queryFn: fetchAtlasIndex,
    staleTime: Infinity,
  });

export const useAtlasPlace = (id: string | undefined) =>
  useQuery({
    queryKey: ['season-atlas', id],
    queryFn: () => fetchAtlasPlace(id!),
    enabled: Boolean(id),
    staleTime: Infinity,
  });

export const useAtlasCurves = () =>
  useQuery({
    queryKey: ['season-atlas', 'curves'],
    queryFn: fetchAtlasCurves,
    staleTime: Infinity,
  });

export function usePlaceName() {
  const { t, i18n } = useTranslation('common');
  return (
    place: Pick<AtlasPlaceSummary, 'kind' | 'iso' | 'name' | 'continent'>
  ) => placeLabel(place, i18n.language, (key, vars) => t(`data.${key}`, vars));
}

/** "in Norway", "en Norvège", "w Norwegii": the reports namespace says it for
 *  every place, because no rule makes it from the name. A place newer than the
 *  app stands in brackets. */
export function useInPlace() {
  const { t } = useTranslation('reports');
  const placeName = usePlaceName();
  return (
    place: Pick<AtlasPlaceSummary, 'id' | 'kind' | 'iso' | 'name' | 'continent'>
  ): string =>
    t(`inPlace.${place.id}`, { defaultValue: `(${placeName(place)})` });
}

/** Days and months of a year without a 29 February. */
function dayWords(language: string) {
  const format = (options: Intl.DateTimeFormatOptions) => {
    const words = new Intl.DateTimeFormat(language, options);
    return (month: number, day: number) =>
      words.format(new Date(2026, month, day));
  };
  const short = format({ day: 'numeric', month: 'short' });
  const long = format({ day: 'numeric', month: 'long' });
  const month = format({ month: 'long' });
  const letter = format({ month: 'narrow' });
  return {
    /** "5 Oct" */
    day: (day: number) => short(0, day),
    /** "5 October" */
    dayLong: (day: number) => long(0, day),
    /** "October", from 0. */
    month: (m: number) => month(m, 15),
    /** "O", from 0. */
    letter: (m: number) => letter(m, 15),
  };
}

/** `dayWords` in the page's language. */
export function useDayWords() {
  const { language } = useTranslation().i18n;
  return useMemo(() => dayWords(language), [language]);
}
