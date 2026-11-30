import { describe, expect, it } from 'vitest';
import { SPECIES_DATA } from '@/data/species';

type RecipesFile = {
  list_of_recipes: Record<string, { species: string[] }>;
};
const files = import.meta.glob<RecipesFile>('../i18n/locales/*/recipes.json', {
  eager: true,
  import: 'default',
});
const ids = new Set(SPECIES_DATA.map(s => s.id));

// The route panel looks every recipe species up on the map: anything else
// (an ingredient such as bread) shows as missing and the dish never completes.
describe('recipe species', () => {
  for (const [path, file] of Object.entries(files))
    it(`${path}: every one is a species on the map`, () => {
      for (const [id, recipe] of Object.entries(file.list_of_recipes))
        for (const species of recipe.species)
          expect(ids.has(species), `${id}: ${species}`).toBe(true);
    });
});
