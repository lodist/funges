/** Which toxic species a catalog species is mistaken for, and what its page
 *  says about them in search. Shared by the app and the build step that writes
 *  each page's static HTML (scripts/seo-pages.ts), so both say the same. */
import type { Species } from '../data/species';
import {
  TOXIC_SPECIES,
  type ToxicSeverity,
  type ToxicSpecies,
} from '../data/toxic-species';

const SEVERITY_ORDER: ToxicSeverity[] = ['lethal', 'toxic', 'inedible'];

/** Its look-alikes, the deadliest first. A composite (Chanterelles, Boletus)
 *  warns of its members' too. */
export function lookalikesOf({
  id,
  compositeOf = [],
}: Pick<Species, 'id' | 'compositeOf'>): ToxicSpecies[] {
  const ids = [id, ...compositeOf];
  return TOXIC_SPECIES.filter(toxic =>
    toxic.confusedWithSpeciesIds.some(other => ids.includes(other))
  ).sort(
    (a, b) =>
      SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
  );
}

/** What search engines show in full. */
const DESCRIPTION_MAX = 160;

/** A species page's title and description. One with poisonous look-alikes says
 *  so first and names them, as many as fit: "sanchas venenosas" is what people
 *  search for. Never that a find is edible: no page can know that. */
export function speciesHead(
  species: Pick<
    Species,
    'id' | 'compositeOf' | 'scientificName' | 'psychoactive'
  >,
  name: string,
  /** The species namespace's `page.*` texts. */
  say: (key: string, vars: Record<string, string>) => string
): { title: string; description: string } {
  const vars = { name, latin: species.scientificName };
  const plain = {
    title: say('title', vars),
    description: say('description', vars),
  };
  if (species.psychoactive)
    return { ...plain, description: say('descriptionPsychoactive', vars) };
  const toxic = lookalikesOf(species)
    .filter(l => l.severity !== 'inedible')
    .map(l => l.scientificName);
  if (!toxic.length) return plain;
  const named = [2, 1]
    .map(count =>
      say('descriptionToxic', {
        ...vars,
        toxic: toxic.slice(0, count).join(', '),
      })
    )
    .find(text => text.length <= DESCRIPTION_MAX);
  return {
    title: say('titleToxic', vars),
    description: named ?? plain.description,
  };
}
