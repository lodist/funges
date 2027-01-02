import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { GENERATED_SPECIES_DATA } from '@/generated/species-catalog';
import { spectacleByCode } from '@/lib/bloom';
import { IN_SEASON_CODE } from '@/lib/in-season';

export interface Species {
  id: string;
  nameKey: string;
  scientificName: string;
  category: 'mushroom' | 'plant' | 'berry' | 'nut' | 'flower';
  emoji: string;
  descriptionKey: string;
  howToKey: string;
  season?: string;
  /** Its months (1–12) region by region, as they are there, where those words
   *  are not exact enough; and the ones it is at its best. */
  seasonMonths?: Partial<Record<ForecastRegion, number[]>>;
  bestMonths?: Partial<Record<ForecastRegion, number[]>>;
  habitat?: string;
  /** Not food (Liberty Cap): a badge, a Medicine section, no recipes. */
  psychoactive?: boolean;
  showOnMap?: boolean;
  forecastRegions?: readonly ForecastRegion[];
  /** A map layer scored as the best of these species, not a taxon of its own. */
  compositeOf?: readonly string[];
  /** Off until its look-alike review: photo ID names it like any species outside the catalog. */
  photoId?: false;
}

export type ForecastRegion = 'NE' | 'SE' | 'USE' | 'USW' | 'ANZ' | 'RU';

export interface SpeciesOption {
  code: string;
  emoji: string;
  category: Species['category'];
}

export interface SpeciesWithTranslations extends Omit<
  Species,
  'nameKey' | 'descriptionKey' | 'howToKey'
> {
  name: string;
  description: string;
  howTo: string;
  /** Its entry in species.json's list_of_species (not always the id). */
  translationKey: string;
}

export const SPECIES_DATA: Species[] = GENERATED_SPECIES_DATA;

export const useSpeciesData = (): SpeciesWithTranslations[] => {
  const { t } = useTranslation('species', { keyPrefix: 'list_of_species' });

  return useMemo(
    () =>
      SPECIES_DATA.map(species => ({
        ...species,
        translationKey: species.nameKey.replace(/\.name$/, ''),
        name: t(species.nameKey),
        description: t(species.descriptionKey),
        howTo: t(species.howToKey),
      })),
    [t]
  );
};

export const getSpeciesById = (id: string): Species | undefined =>
  SPECIES_DATA.find(species => species.id === id);

/**
 * The `list_of_species.*` name key for an id. Keys follow the manifest's
 * translationKey, which differs from the id for a few species
 * (`chicken-of-the-woods` → `chickenOfTheWoods`), so `${id}.name` is not safe.
 */
export const speciesNameKey = (id: string): string =>
  getSpeciesById(id)?.nameKey ?? `${id}.name`;

export const getSpeciesByCategory = (
  category: Species['category']
): Species[] => SPECIES_DATA.filter(species => species.category === category);

export const getAllSpecies = (): Species[] => SPECIES_DATA;

/** The species-type filter chips (map species panel, "Species in this area",
 * Species page): `labelKey` is in the `species` namespace, the icon is
 * `CATEGORY_ICONS[value]`. */
export const CATEGORY_FILTERS: readonly {
  value: Species['category'];
  labelKey: string;
}[] = [
  { value: 'mushroom', labelKey: 'mushrooms' },
  { value: 'plant', labelKey: 'plants' },
  { value: 'berry', labelKey: 'berries' },
  { value: 'nut', labelKey: 'nuts' },
  { value: 'flower', labelKey: 'flowers' },
];

// region is mandatory on purpose: an optional one degraded to "no filter", so a
// caller that forgot it silently got the all-regions list back (parasol selectable
// in the US, asparagus in NE). Now that mistake is a type error.
export const getSpeciesOptions = (region: ForecastRegion): SpeciesOption[] =>
  SPECIES_DATA.filter(
    ({ showOnMap, forecastRegions }) =>
      showOnMap && forecastRegions?.includes(region)
  ).map(({ id, emoji, category }) => ({ code: id, emoji, category }));

/** What the map opens with: no single species has something to show all year. */
export const DEFAULT_MAP_SPECIES = IN_SEASON_CODE;

/**
 * A species the map can show somewhere — the check a URL or saved code must pass.
 * What is in season and the spectacle layers (cherry blossom, ...) pass too: they
 * are picked like a species, but they are not in the catalog (see
 * lib/in-season.ts and lib/bloom.ts).
 */
export const isMapSpecies = (code: string | null | undefined): boolean =>
  !!code &&
  (code === IN_SEASON_CODE ||
    spectacleByCode(code) !== undefined ||
    SPECIES_DATA.some(({ id, showOnMap }) => id === code && showOnMap));
