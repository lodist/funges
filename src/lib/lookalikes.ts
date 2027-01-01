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

const genusOf = (toxic: ToxicSpecies) => toxic.scientificName.split(' ')[0];

export interface LookalikeGroup {
  severity: ToxicSeverity;
  species: ToxicSpecies[];
  /** identify.json keys: how to tell them apart, each said once. */
  checks: string[];
  /** What they do to you, where it is the same for all of them. */
  reasonKey: string | null;
}

/** The look-alikes a reader tells apart in one go: of one genus, or by the same
 *  checks. Eleven names beside a porcini are two things to look for. */
export function lookalikeGroups(
  species: Pick<Species, 'id' | 'compositeOf'>
): LookalikeGroup[] {
  const ids = [species.id, ...(species.compositeOf ?? [])];
  const groups: (LookalikeGroup & { told: string[] })[] = [];
  for (const toxic of lookalikesOf(species)) {
    const checks = toxic.checksFor?.[species.id] ?? toxic.checkKeys;
    const told = [...checks].sort().join();
    const group = groups.find(
      ({ severity, species, told: theirs }) =>
        severity === toxic.severity &&
        (theirs.includes(told) ||
          species.some(s => genusOf(s) === genusOf(toxic)))
    );
    if (group) {
      group.species.push(toxic);
      group.checks.push(...checks.filter(key => !group.checks.includes(key)));
      group.told.push(told);
      if (group.reasonKey !== toxic.reasonKey) group.reasonKey = null;
    } else {
      groups.push({
        severity: toxic.severity,
        species: [toxic],
        checks: [...checks],
        reasonKey: toxic.reasonKey,
        told: [told],
      });
    }
  }
  // Among equally toxic ones, first those Photo ID warns of by themselves.
  const critical = (group: LookalikeGroup) =>
    group.species.some(toxic =>
      toxic.criticalConfusions?.some(c => ids.includes(c.catalogId))
    );
  groups.sort(
    (a, b) =>
      SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) ||
      Number(critical(b)) - Number(critical(a))
  );
  return groups.map(({ severity, species, checks, reasonKey }) => {
    // Each genus together, so the page can write it short.
    const genera = species.map(genusOf);
    return {
      severity,
      species: [...species].sort(
        (a, b) => genera.indexOf(genusOf(a)) - genera.indexOf(genusOf(b))
      ),
      checks,
      reasonKey,
    };
  });
}

/** Their names in one line, a genus in full only the first time. */
export const shortNames = (species: ToxicSpecies[]): string[] =>
  species.map((toxic, i) =>
    i > 0 && genusOf(species[i - 1]) === genusOf(toxic)
      ? toxic.scientificName.replace(genusOf(toxic), `${genusOf(toxic)[0]}.`)
      : toxic.scientificName
  );

/** What a line calls them: each common name once (seven earthballs are one),
 *  the Latin of those a language has no name for, and the Latin of the others. */
export function lineNames(
  species: ToxicSpecies[],
  /** identify.json `toxicity.names.*`, the Latin one where there is no other. */
  nameOf: (toxic: ToxicSpecies) => string
): { common: string[]; unnamed: string[]; latin: string[] } {
  const hasName = (toxic: ToxicSpecies) =>
    nameOf(toxic) !== toxic.scientificName;
  const named = species.filter(hasName);
  return {
    common: [...new Set(named.map(nameOf))],
    unnamed: shortNames(species.filter(toxic => !hasName(toxic))),
    latin: shortNames(named),
  };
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
