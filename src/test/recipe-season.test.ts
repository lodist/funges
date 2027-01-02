import { describe, expect, it } from 'vitest';
import type { Recipe } from '@/data/recipes';
import { comingBack, readyBy } from '@/lib/recipe-season';

const recipe = (species: string[]) => ({ species }) as Recipe;
const never = () => false;

describe('a recipe is ready by its main ingredient', () => {
  it('shows the main ingredient even when a side green scores higher', () => {
    expect(
      readyBy(
        recipe(['amaranth', 'dandelion']),
        { amaranth: 8.2, dandelion: 10 },
        never
      )
    ).toEqual({ speciesId: 'amaranth', out: 8.2 });
  });

  it('is not ready when only a side ingredient is in season', () => {
    expect(
      readyBy(recipe(['st_george', 'nettle']), { nettle: 10 }, never)
    ).toBeNull();
  });

  it('counts a sibling that cooks like the main ingredient', () => {
    expect(readyBy(recipe(['chant']), { winter_chant: 9.3 }, never)).toEqual({
      speciesId: 'winter_chant',
      out: 9.3,
    });
  });

  it('falls back to the season when the day has no scores', () => {
    const nettles = (id: string) => id === 'nettle';
    expect(readyBy(recipe(['nettle']), null, nettles)).toEqual({
      speciesId: 'nettle',
    });
    expect(readyBy(recipe(['morel', 'nettle']), null, nettles)).toBeNull();
    // With scores, the day decides.
    expect(readyBy(recipe(['nettle']), {}, nettles)).toBeNull();
  });

  it('ranks by how soon the main ingredient comes back', () => {
    const rank = (place: 'next' | 'later') =>
      comingBack(recipe(['morel']), () => place);
    expect(rank('next')).toBeLessThan(rank('later'));
  });
});
