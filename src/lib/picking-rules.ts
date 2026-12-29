/**
 * The rules for picking mushrooms for your own use, by region, for the map's
 * area panel. Two files, loaded when the panel first opens:
 * `picking-rules.json` holds the rules as codes the app turns into sentences
 * (`map:pickingRules`), each with its source, and is checked by hand once a
 * year; `picking-regions.json` says which region a point is in
 * (scripts/build_picking_regions.py). A rule nobody could confirm stays in as
 * `unknown` or `unclear`: the panel then only says whom to ask.
 */
import type { GeoJSONFeature } from 'maplibre-gl';
import { type LngLat, getRepresentativeLngLat } from '@/lib/geo';

export type PickingPermit =
  | 'none'
  /** US states: none on land the state owns. */
  | 'stateLand'
  | 'some_areas'
  | 'required'
  | 'visitors'
  | 'varies'
  | 'banned'
  /** The text forbids taking plants and does not name mushrooms. */
  | 'unclear'
  | 'unknown';

/** A rule beside the permit and the limit: its code, or the code with a value. */
export type PickingNote =
  | string
  | { hours: 'daylight' | [string, string | null] }
  | { closedWeekdays: number[] }
  | { openWeekdays: number[] }
  | { closedUntil: number }
  | { untilFromOctober: string }
  | { season: { species: string[]; from: string; to?: string } }
  | { bannedIn: string[] };

export interface PickingRule {
  /** A country's code, which the browser can name. */
  iso?: string;
  /** Any other region's name by app language; `en` stands in. */
  name?: { en: string } & Record<string, string>;
  permit: PickingPermit;
  /** A day's limit per person; missing where none was found. */
  limit?: [amount: number, unit: string] | 'none' | 'varies';
  notes?: PickingNote[];
  /** The last day a yearly rule holds. */
  until?: string;
  source?: string;
  official?: boolean;
}

interface RulesFile {
  checked: string;
  regions: Record<string, PickingRule>;
}

/** Rows of runs, north to south: region, number of cells, region, ... */
interface RegionsFile {
  step: number;
  ids: string[];
  grids: { west: number; north: number; rows: number[][] }[];
}

export interface PickingRules {
  checked: string;
  /** The regions an area touches, the one its middle is in first. */
  at: (feature: GeoJSONFeature, today: string) => [string, PickingRule][];
}

export function regionAt(file: RegionsFile, [lng, lat]: LngLat): string | null {
  for (const { west, north, rows } of file.grids) {
    const row = rows[Math.floor((north - lat) / file.step)];
    const x = Math.floor((lng - west) / file.step);
    if (!row || x < 0) continue;
    for (let i = 0, end = 0; i < row.length; i += 2) {
      end += row[i + 1];
      if (x < end) {
        if (row[i] >= 0) return file.ids[row[i]];
        break;
      }
    }
  }
  return null;
}

/** An area's middle, then its corners. */
function pointsOf(feature: GeoJSONFeature): LngLat[] {
  const { geometry } = feature;
  const corners =
    geometry.type === 'Polygon'
      ? geometry.coordinates[0]
      : geometry.type === 'MultiPolygon'
        ? geometry.coordinates.flatMap(polygon => polygon[0])
        : [];
  return [getRepresentativeLngLat(feature), ...(corners as LngLat[])];
}

/** A rule past its last day is one to ask about, until it is checked again. */
export const inForce = (rule: PickingRule, today: string): PickingRule =>
  rule.until && rule.until < today
    ? {
        iso: rule.iso,
        name: rule.name,
        permit: 'unknown',
        source: rule.source,
        official: rule.official,
      }
    : rule;

let loading: Promise<PickingRules> | undefined;

export function loadPickingRules(): Promise<PickingRules> {
  loading ??= Promise.all([
    import('@/data/picking-rules.json'),
    import('@/data/picking-regions.json'),
  ]).then(
    ([rules, regions]) => {
      const { checked, regions: byId } = rules.default as unknown as RulesFile;
      const file = regions.default as RegionsFile;
      return {
        checked,
        at: (feature, today) =>
          [...new Set(pointsOf(feature).map(point => regionAt(file, point)))]
            .filter(id => id !== null)
            .map(id => [id, inForce(byId[id], today)]),
      };
    },
    error => {
      // Offline before the files were kept: try again at the next panel.
      loading = undefined;
      throw error;
    }
  );
  return loading;
}
