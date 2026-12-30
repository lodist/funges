import { useTranslation } from 'react-i18next';
import { getSpeciesById, speciesNameKey } from '@/data/species';
import type { Spot, SpotSpecies } from '@/lib/spots';

/** What spots, their species and their days are called on screen. */
export function useSpotText() {
  const { t, i18n } = useTranslation('spots');
  const { t: tSpecies } = useTranslation('species');
  // A day is a calendar date, not a moment: read and shown in the same zone.
  const date = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const dayLabel = (day: string) => date.format(Date.parse(day));

  const speciesLabel = ({ id, name }: SpotSpecies) =>
    // An id this version does not know (a file from a newer one) shows as is.
    id
      ? getSpeciesById(id)
        ? tSpecies(`list_of_species.${speciesNameKey(id)}`)
        : id
      : (name ?? '');

  /** Its name, or what grows there. */
  const spotLabel = (spot: Spot) =>
    spot.name || spot.species.map(speciesLabel).join(', ') || t('card.unknown');

  return { dayLabel, speciesLabel, spotLabel };
}
