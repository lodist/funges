/** The season atlas's files, as the site serves them (public/season-atlas/,
 *  written by scripts/build_season_atlas_site.py). Apart from season-atlas.ts,
 *  which the build imports and so can't read import.meta.env. */
import type { AtlasCurve, AtlasIndex, AtlasPlace } from './season-atlas';

export const ATLAS_BASE = `${import.meta.env.BASE_URL}season-atlas/`;

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(`${ATLAS_BASE}${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return (await response.json()) as T;
}

export const fetchAtlasIndex = () => fetchJson<AtlasIndex>('index.json');
export const fetchAtlasPlace = (id: string) =>
  fetchJson<AtlasPlace>(`${id}.json`);

export type AtlasCurves = Record<string, Record<string, AtlasCurve>>;

/** Every place's curves together: place, then species. */
export async function fetchAtlasCurves(): Promise<AtlasCurves> {
  const compact =
    await fetchJson<Record<string, Record<string, number[]>>>('curves.json');
  return Object.fromEntries(
    Object.entries(compact).map(([place, species]) => [
      place,
      Object.fromEntries(
        Object.entries(species).map(([key, [records, ...months]]) => [
          key,
          { records, curve: months.map(v => v / 100) },
        ])
      ),
    ])
  );
}
