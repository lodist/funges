import { GENERATED_REGION_BOUNDARIES } from '@/generated/species-catalog';

type Ring = readonly (readonly [number, number])[];

/** Even-odd ray test against rings of [lon, lat]: the same as
 *  backend/species_registry.py's in_outline, so the species list and the
 *  scores agree about where a region starts. */
export function inOutline(
  rings: readonly Ring[],
  [lng, lat]: [number, number]
): boolean {
  let inside = false;
  for (const ring of rings)
    for (let i = 1; i < ring.length; i++) {
      const [x1, y1] = ring[i - 1];
      const [x2, y2] = ring[i];
      if (
        y1 > lat !== y2 > lat &&
        lng < x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1)
      )
        inside = !inside;
    }
  return inside;
}

/** Russia, Kaliningrad to the antimeridian, where the RU region scores. */
export function inRussia(point: [number, number]): boolean {
  return inOutline(
    GENERATED_REGION_BOUNDARIES.ruOutline as readonly Ring[],
    point
  );
}
