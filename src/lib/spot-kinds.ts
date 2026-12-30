import { getSpeciesById } from '@/data/species';
import type { SpotSpecies } from '@/lib/spots';

/** What the pins of My spots are told apart by, in the order of the menu. */
export const SPOT_KINDS = ['mushroom', 'plant', 'berry', 'unknown'] as const;
export type SpotKind = (typeof SPOT_KINDS)[number];

/** Nuts go with the berries, as in the app's lists, and flowers with the
 *  plants. A name of the visitor's own says nothing about its kind. */
export function spotKind(species: SpotSpecies | null): SpotKind {
  const category = species?.id && getSpeciesById(species.id)?.category;
  if (!category) return 'unknown';
  if (category === 'nut') return 'berry';
  if (category === 'flower') return 'plant';
  return category;
}
