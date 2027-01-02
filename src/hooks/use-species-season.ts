import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAtlasCurves } from '@/components/data/use-atlas';
import type { ForecastRegion } from '@/data/species';
import { indexedLanguage, localPlaces } from '@/lib/seo-pages';
import {
  readerSeason,
  type Grown,
  type SpeciesSeason,
} from '@/lib/species-season';

/** Each species' season for a reader in `region`. */
export function useSpeciesSeason(region: ForecastRegion | undefined) {
  const curves = useAtlasCurves().data;
  const { language } = useTranslation('common').i18n;
  return useMemo(() => {
    const home = localPlaces(indexedLanguage(language));
    // The lists ask again for every comparison of a sort.
    const known = new Map<string, SpeciesSeason>();
    return (species: Grown): SpeciesSeason => {
      const season =
        known.get(species.id) ?? readerSeason(species, curves, region, home);
      known.set(species.id, season);
      return season;
    };
  }, [curves, region, language]);
}
