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

  const speciesLabel = (species: SpotSpecies | null) => {
    if (!species) return t('card.unknown');
    const { id, name = '' } = species;
    if (!id) return name;
    // An id this version does not know (a file from a newer one) shows as is.
    return getSpeciesById(id)
      ? tSpecies(`list_of_species.${speciesNameKey(id)}`)
      : id;
  };

  /** What tells one spot from another: what grows there, and since when. */
  const spotLabel = ({ species, found }: Spot) =>
    `${speciesLabel(species)}, ${dayLabel(found)}`;

  return { dayLabel, speciesLabel, spotLabel };
}
