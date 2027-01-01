import { describe, expect, it } from 'vitest';
import { SPECIES_DATA } from '@/data/species';
import { TOXIC_SPECIES } from '@/data/toxic-species';
import { lookalikeGroups, lookalikesOf, shortNames } from '@/lib/lookalikes';

const files = import.meta.glob<Record<string, unknown>>(
  '../i18n/locales/*/identify.json',
  { eager: true, import: 'default' }
);
const text = (file: Record<string, unknown>, key: string) =>
  key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      file
    );
const names = (id: string) =>
  lookalikeGroups(SPECIES_DATA.find(s => s.id === id)!).map(group =>
    shortNames(group.species).join(', ')
  );

describe('look-alikes on a species page', () => {
  it('leaves none out, and says how to tell each apart', () => {
    for (const species of SPECIES_DATA) {
      const groups = lookalikeGroups(species);
      expect(
        groups.flatMap(g => g.species.map(s => s.id)).sort(),
        species.id
      ).toEqual(
        lookalikesOf(species)
          .map(s => s.id)
          .sort()
      );
      for (const group of groups) {
        expect(group.checks.length, species.id).toBeGreaterThan(0);
        expect(new Set(group.checks).size).toBe(group.checks.length);
        // Nothing deadly under a milder badge.
        for (const s of group.species) expect(s.severity).toBe(group.severity);
      }
    }
  });

  it('puts one genus, or the same checks, on one line, deadliest first', () => {
    expect(names('oyster-mushroom')).toEqual([
      'Pleurocybella porrigens',
      'Omphalotus olearius, O. illudens, O. olivascens, O. subilludens, O. nidiformis',
      'Hypholoma fasciculare',
    ]);
    expect(names('ramps')).toEqual([
      'Colchicum autumnale, Convallaria majalis, Veratrum viride, Melanthium parviflorum',
    ]);
    expect(names('mushroom')).toHaveLength(2);
    // Both only toxic, but one of them turns on you with a glass of wine.
    expect(names('shaggy_mane')[0]).toBe('Coprinopsis atramentaria');
  });

  it('has the text of every page check in every language, and none about a photo', () => {
    const keys = TOXIC_SPECIES.flatMap(toxic =>
      Object.values(toxic.checksFor ?? {}).flat()
    );
    expect(Object.keys(files)).toHaveLength(8);
    for (const [path, file] of Object.entries(files))
      for (const key of keys)
        expect(text(file, key!), `${path} ${key}`).toBeTypeOf('string');
    const en = files['../i18n/locales/en/identify.json'];
    for (const key of keys)
      expect(text(en, key!)).not.toContain('among the matches');
  });
});
