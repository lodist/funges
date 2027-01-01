import { recipeSpeciesFamily, type Recipe } from '@/data/recipes';
import { getSpeciesById } from '@/data/species';
import {
  seasonPlace,
  speciesSeasons,
  type Season,
  type SeasonPlace,
} from '@/lib/seasons';

/** The wild ingredient that makes a recipe cookable today. `out` is how much of
 *  it is out (CurrentScores), absent when the forecast is unavailable and the
 *  calendar alone decided. */
export interface ReadyBy {
  speciesId: string;
  out?: number;
}

/**
 * A recipe is ready when its main wild ingredient, the first one listed and
 * the one the dish is named for, or a sibling that cooks like it, is out
 * today; offline, when its season is today's. Any ingredient used to do: a
 * side green at 10 made an amaranth dish read "Dandelion", and a spring St
 * George's frittata "ready" in October because of its nettles.
 */
export function readyBy(
  recipe: Recipe,
  today: Record<string, number> | null,
  season: Season
): ReadyBy | null {
  const [main] = recipe.species;
  if (!main) return null;
  let best: ReadyBy | null = null;
  for (const member of recipeSpeciesFamily(main)) {
    if (today) {
      const out = today[member];
      if (out !== undefined && (best?.out ?? -1) < out) {
        best = { speciesId: member, out };
      }
    } else if (
      !best &&
      speciesSeasons(getSpeciesById(member)?.season).includes(season)
    ) {
      best = { speciesId: member };
    }
  }
  return best;
}

/** How soon a recipe's ingredient comes back: next season first. */
export const COMING_BACK: SeasonPlace[] = ['next', 'later', 'before', 'now'];

/** How soon the main ingredient comes back, as a COMING_BACK rank. */
export function comingBack(recipe: Recipe, season: Season) {
  return COMING_BACK.indexOf(
    seasonPlace(
      speciesSeasons(getSpeciesById(recipe.species[0])?.season),
      season
    )
  );
}
