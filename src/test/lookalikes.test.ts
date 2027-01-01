import { describe, expect, it } from 'vitest';
import { SPECIES_DATA } from '@/data/species';
import { TOXIC_SPECIES } from '@/data/toxic-species';
import {
  lineNames,
  lookalikeGroups,
  lookalikesOf,
  shortNames,
} from '@/lib/lookalikes';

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

  it('calls each by a name in every language, and by no Latin but its own', () => {
    const onPages = TOXIC_SPECIES.filter(
      toxic => toxic.confusedWithSpeciesIds.length > 0
    );
    const latin = new Set(TOXIC_SPECIES.map(toxic => toxic.scientificName));
    for (const [path, file] of Object.entries(files))
      for (const { id, scientificName } of onPages) {
        const name = text(file, `toxicity.names.${id}`);
        expect(name, `${path} ${id}`).toBeTypeOf('string');
        if (name !== scientificName)
          expect(latin.has(name as string), `${path} ${id}`).toBe(false);
      }
  });

  it('says a shared name once, and keeps the Latin where there is no name', () => {
    const line = (lang: string, id: string, n: number) =>
      lineNames(
        lookalikeGroups(SPECIES_DATA.find(s => s.id === id)!)[n].species,
        toxic =>
          text(
            files[`../i18n/locales/${lang}/identify.json`],
            `toxicity.names.${toxic.id}`
          ) as string
      );
    expect(line('en', 'oyster-mushroom', 1)).toEqual({
      common: ["Jack-o'-lantern", 'Ghost fungus'],
      unnamed: [],
      latin: [
        'Omphalotus olearius',
        'O. illudens',
        'O. olivascens',
        'O. subilludens',
        'O. nidiformis',
      ],
    });
    expect(line('de', 'ramps', 0)).toEqual({
      common: ['Herbstzeitlose', 'Maiglöckchen', 'Grüner Germer'],
      unnamed: ['Melanthium parviflorum'],
      latin: ['Colchicum autumnale', 'Convallaria majalis', 'Veratrum viride'],
    });
  });
});
