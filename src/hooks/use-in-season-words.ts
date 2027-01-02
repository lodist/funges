import { useTranslation } from 'react-i18next';
import { speciesNameKey } from '@/data/species';
import { inSeasonHere, useMapStore } from '@/store/mapStore';

/** "In season now" and its species' names in one line, for the region on the map. */
export function useInSeasonWords() {
  const { t } = useTranslation('species');
  const { species, few } = useMapStore(inSeasonHere);
  const names = species.map(id => t(`list_of_species.${speciesNameKey(id)}`));
  return {
    species,
    few,
    title: t('groups.now'),
    names: names.join(', '),
  };
}
