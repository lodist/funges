/**
 * The visitor's own foraging spots. Kept in this browser and nowhere else: no
 * account, nothing sent, so the only copy elsewhere is the file they export.
 */
import { useSyncExternalStore } from 'react';

export interface SpotSpecies {
  /** A species of the app's list (its SPECIES_DATA id). */
  id?: string;
  /** Or the visitor's own name for it: a note, never matched to a species. */
  name?: string;
  /** Days it was found there, YYYY-MM-DD, newest first. */
  found: string[];
}

export interface Spot {
  id: string;
  lat: number;
  lon: number;
  /** '' until named. */
  name: string;
  note: string;
  /** What grows there; empty while the visitor does not know yet. */
  species: SpotSpecies[];
  created: number;
  /** When it last changed, ms. */
  updated: number;
}

export type SpotFields = Pick<
  Spot,
  'lat' | 'lon' | 'name' | 'note' | 'species'
>;

export const NAME_LENGTH = 80;
export const NOTE_LENGTH = 2000;
const KEY = 'my-spots';
/** About a megabyte the app can download again: the first thing to go when
 *  the browser has no room left for a spot. */
const EXPENDABLE_KEY = 'worth-foraging-now:v1';

/** The browser would not keep the change: storage full or blocked. */
export class SpotsNotSavedError extends Error {}

const isDay = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value));
const text = (value: unknown, length: number) =>
  typeof value === 'string' ? value.trim().slice(0, length) : '';
const within = (value: unknown, limit: number): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  Math.abs(value) <= limit;
/** About 10 cm: finer than any phone's position. */
const rounded = (value: number) => Math.round(value * 1e6) / 1e6;

/** Days without repeats, newest first. */
export const sortedDays = (days: string[]) =>
  [...new Set(days)].sort().reverse();

function toSpecies(value: unknown): SpotSpecies[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): SpotSpecies[] => {
    const { id, name, found } = (entry ?? {}) as Record<string, unknown>;
    const days = sortedDays(Array.isArray(found) ? found.filter(isDay) : []);
    const cleanId = text(id, NAME_LENGTH);
    const cleanName = text(name, NAME_LENGTH);
    if (cleanId) return [{ id: cleanId, found: days }];
    return cleanName ? [{ name: cleanName, found: days }] : [];
  });
}

/** A spot from stored or imported data; null when it has no usable place. */
export function toSpot(value: unknown): Spot | null {
  const spot = (value ?? {}) as Record<string, unknown>;
  const id = text(spot.id, NAME_LENGTH);
  if (!id || !within(spot.lat, 90) || !within(spot.lon, 180)) return null;
  const updated = within(spot.updated, Infinity) ? spot.updated : 0;
  return {
    id,
    lat: rounded(spot.lat),
    lon: rounded(spot.lon),
    name: text(spot.name, NAME_LENGTH),
    note: text(spot.note, NOTE_LENGTH),
    species: toSpecies(spot.species),
    created: within(spot.created, Infinity) ? spot.created : updated,
    updated,
  };
}

let list: Spot[] | null = null;
const listeners = new Set<() => void>();

function read(): Spot[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(stored)
      ? stored.flatMap(entry => toSpot(entry) ?? [])
      : [];
  } catch {
    return [];
  }
}

/** Every spot, newest first. The same array until something changes. */
export const spots = (): Spot[] => (list ??= read());

const changed = () => {
  list = null;
  listeners.forEach(listener => listener());
};

function write(next: Spot[]) {
  const value = JSON.stringify(next);
  try {
    localStorage.setItem(KEY, value);
  } catch {
    try {
      localStorage.removeItem(EXPENDABLE_KEY);
      localStorage.setItem(KEY, value);
    } catch {
      throw new SpotsNotSavedError();
    }
  }
  changed();
}

/** Keep a new spot, or the new fields of the one with `id`. Throws
 *  SpotsNotSavedError when the browser would not keep it. */
export function saveSpot(fields: SpotFields, id?: string): Spot {
  // The stored list, not the one in memory: another tab may have added to it.
  const all = read();
  const before = all.find(spot => spot.id === id);
  const now = Date.now();
  const spot = toSpot({
    ...fields,
    id: before?.id ?? crypto.randomUUID(),
    created: before?.created ?? now,
    updated: now,
  });
  if (!spot) throw new RangeError('A spot needs a place on the map');
  write(before ? all.map(s => (s.id === spot.id ? spot : s)) : [spot, ...all]);
  // Asks the browser not to clear the spots when the device runs low on space.
  void navigator.storage?.persist?.().catch(() => false);
  return spot;
}

export function removeSpot(id: string) {
  write(read().filter(spot => spot.id !== id));
}

/** The spots as GeoJSON, which other map apps open too. `title` names a spot
 *  for them; what this app reads back is under `funges`. */
export const spotsToFile = (all: Spot[], title: (spot: Spot) => string) =>
  JSON.stringify(
    {
      type: 'FeatureCollection',
      features: all.map(spot => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [spot.lon, spot.lat] },
        properties: { name: title(spot), description: spot.note, funges: spot },
      })),
    },
    null,
    2
  );

/** The spots of an exported file. Throws when it is not one. */
export function spotsFromFile(content: string): Spot[] {
  const file = JSON.parse(content) as { features?: unknown } | null;
  if (!Array.isArray(file?.features)) throw new Error('Not a spots file');
  const found = file.features.flatMap(
    feature =>
      toSpot(
        (feature as { properties?: { funges?: unknown } } | null)?.properties
          ?.funges
      ) ?? []
  );
  if (!found.length && file.features.length)
    throw new Error('Not a spots file');
  return found;
}

/** Add a file's spots to the ones here. A spot in both keeps its newer copy;
 *  nothing here is removed. Returns how many were added or renewed. */
export function importSpots(incoming: Spot[]): number {
  const all = new Map(read().map(spot => [spot.id, spot]));
  let count = 0;
  for (const spot of incoming) {
    const here = all.get(spot.id);
    if (here && here.updated >= spot.updated) continue;
    all.set(spot.id, spot);
    count++;
  }
  if (count) write([...all.values()].sort((a, b) => b.created - a.created));
  return count;
}

const subscribe = (listener: () => void) => {
  const otherTab = (event: StorageEvent) => {
    // A null key is the whole storage cleared.
    if (event.key === KEY || event.key === null) changed();
  };
  listeners.add(listener);
  window.addEventListener('storage', otherTab);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', otherTab);
  };
};
const none: Spot[] = [];

export const useSpots = () =>
  useSyncExternalStore(subscribe, spots, () => none);

/** Read the device again (tests). */
export const reset = changed;
