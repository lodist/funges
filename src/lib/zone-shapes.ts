import SHAPES from '@/data/zone-shapes.json';
import type { RegionId } from '@/lib/data';
import type { Position } from '@/lib/region-map';

/** A zone's outline, built by scripts/build_zone_shapes.py. */
export interface ZoneShape {
  /** Where its name stands. */
  at: Position;
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon;
}

/** Every region's zones. The page ships them instead of reading them from the
 *  day's data: the file can be hours or, offline, days older than the page, and
 *  before 25 Dec 2026 its zones were ovals. */
export const ZONE_SHAPES = SHAPES as unknown as Record<
  RegionId,
  Record<string, ZoneShape>
>;
