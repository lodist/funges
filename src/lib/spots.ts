/**
 * The visitor's own foraging spots. Kept in this browser and nowhere else: no
 * account, nothing sent, so the only copy elsewhere is the file they export.
 * Their photos are in src/lib/spot-photos.ts.
 */
import { useSyncExternalStore } from 'react';
import {
  photoFromText,
  photoToText,
  putPhoto,
  readPhoto,
  removePhotos,
} from '@/lib/spot-photos';

export interface SpotSpecies {
  /** A species of the app's list (its SPECIES_DATA id). */
  id?: string;
  /** Or the visitor's own name for it: a note, never matched to a species. */
  name?: string;
}

export interface Spot {
  id: string;
  lat: number;
  lon: number;
  /** What grows there; null while the visitor does not know yet. */
  species: SpotSpecies | null;
  /** The day it was found, YYYY-MM-DD. */
  found: string;
  note: string;
  /** The id of its photo in src/lib/spot-photos.ts. */
  photo?: string;
  /** The id of the photo it should have: it came in a file without it. */
  missingPhoto?: string;
  created: number;
  /** When it last changed, ms. */
  updated: number;
}

export type SpotFields = Pick<
  Spot,
  'lat' | 'lon' | 'species' | 'found' | 'note'
> & {
  /** A new photo, or the id of the one it has. */
  photo?: Blob | string;
};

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
/** Up to the year 9999, the last one a YYYY-MM-DD can name. */
const isMoment = (value: unknown): value is number =>
  within(value, Date.UTC(9999, 0)) && value >= 0;
/** About 10 cm: finer than any phone's position. */
const rounded = (value: number) => Math.round(value * 1e6) / 1e6;

/** A moment's calendar day where the visitor is, YYYY-MM-DD. */
export const localDay = (time = Date.now()) =>
  new Date(time).toLocaleDateString('sv');

function toSpecies(value: unknown): SpotSpecies | null {
  // The first version on staging kept a list: its first species counts.
  const { id, name } = ([value].flat()[0] ?? {}) as Record<string, unknown>;
  const cleanId = text(id, NAME_LENGTH);
  if (cleanId) return { id: cleanId };
  const cleanName = text(name, NAME_LENGTH);
  return cleanName ? { name: cleanName } : null;
}

/** A spot from stored or imported data; null when it has no usable place. */
export function toSpot(value: unknown): Spot | null {
  const spot = (value ?? {}) as Record<string, unknown>;
  const id = text(spot.id, NAME_LENGTH);
  if (!id || !within(spot.lat, 90) || !within(spot.lon, 180)) return null;
  const updated = isMoment(spot.updated) ? spot.updated : 0;
  const created = isMoment(spot.created) ? spot.created : updated;
  const photo = text(spot.photo, NAME_LENGTH);
  const missingPhoto = text(spot.missingPhoto, NAME_LENGTH);
  return {
    id,
    lat: rounded(spot.lat),
    lon: rounded(spot.lon),
    species: toSpecies(spot.species),
    found: isDay(spot.found) ? spot.found : localDay(created),
    note: text(spot.note, NOTE_LENGTH),
    ...(photo ? { photo } : {}),
    ...(missingPhoto ? { missingPhoto } : {}),
    created,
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

const keepPhoto = (id: string, photo: Blob) =>
  putPhoto(id, photo).catch(() => {
    throw new SpotsNotSavedError();
  });

/** Keep a new spot, or the new fields of the one with `id`. Rejects with
 *  SpotsNotSavedError when the browser would not keep it. */
export async function saveSpot(
  { photo, ...fields }: SpotFields,
  id?: string
): Promise<Spot> {
  // The photo first: a spot never names one that is not there.
  let photoId = photo;
  if (photo instanceof Blob) {
    photoId = crypto.randomUUID();
    await keepPhoto(photoId, photo);
  }
  // The stored list, not the one in memory: another tab may have added to it.
  const all = read();
  const before = all.find(spot => spot.id === id);
  const now = Date.now();
  const spot = toSpot({
    ...fields,
    photo: photoId,
    id: before?.id ?? crypto.randomUUID(),
    created: before?.created ?? now,
    updated: now,
  });
  if (!spot) throw new RangeError('A spot needs a place on the map');
  try {
    write(
      before ? all.map(s => (s.id === spot.id ? spot : s)) : [spot, ...all]
    );
  } catch (error) {
    if (spot.photo && spot.photo !== photo) void removePhotos([spot.photo]);
    throw error;
  }
  if (before?.photo && before.photo !== spot.photo)
    void removePhotos([before.photo]);
  // Asks the browser not to clear the spots when the device runs low on space.
  void navigator.storage?.persist?.().catch(() => false);
  return spot;
}

export async function removeSpot(id: string): Promise<void> {
  const all = read();
  write(all.filter(spot => spot.id !== id));
  await removePhotos(
    all.flatMap(spot => (spot.id === id && spot.photo ? spot.photo : []))
  );
}

/** What a backup file holds: the spots, and photos as text by their id. */
interface SpotsFile {
  spots: Spot[];
  photos: Record<string, unknown>;
}

/** The spots as GeoJSON, which other map apps open too. `title` names a spot
 *  for them; what this app reads back is under `funges` and `photos`. `missing`
 *  counts the photos that could not be read and are not in it. */
export async function spotsToFile(
  all: Spot[],
  title: (spot: Spot) => string,
  withPhotos: boolean
): Promise<{ content: string; missing: number }> {
  const photos: Record<string, string> = {};
  let missing = 0;
  // One at a time: together they can be a hundred megabytes.
  for (const { photo } of withPhotos ? all : []) {
    if (!photo) continue;
    const blob = await readPhoto(photo).catch(() => null);
    if (blob) photos[photo] = await photoToText(blob);
    else missing++;
  }
  const content = JSON.stringify(
    {
      type: 'FeatureCollection',
      features: all.map(spot => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [spot.lon, spot.lat] },
        properties: { name: title(spot), description: spot.note, funges: spot },
      })),
      photos,
    },
    null,
    2
  );
  return { content, missing };
}

/** What an exported file holds. Throws when it is not one. */
export function spotsFromFile(content: string): SpotsFile {
  const file = JSON.parse(content) as {
    features?: unknown;
    photos?: SpotsFile['photos'] | null;
  } | null;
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
  return { spots: found, photos: file.photos ?? {} };
}

/** Add a file's spots to the ones here. A spot in both keeps its newer copy,
 *  and its photo when the file came without photos; nothing here is removed.
 *  Returns how many were added or renewed. */
export async function importSpots({
  spots: incoming,
  photos,
}: SpotsFile): Promise<number> {
  const here = new Map(read().map(spot => [spot.id, spot]));
  const renewed: Spot[] = [];
  const added: string[] = [];
  const replaced: string[] = [];
  try {
    for (const { photo: wanted, ...spot } of incoming) {
      const own = here.get(spot.id);
      const sent = wanted ? photoFromText(photos[wanted]) : null;
      const newer = !own || own.updated < spot.updated;
      // The same spot, but its photo is not here: it came in a file without
      // it, or the browser lost it.
      const lacking = wanted && !(await readPhoto(wanted).catch(() => null));
      const completes =
        own?.updated === spot.updated &&
        sent &&
        lacking &&
        [own.photo, own.missingPhoto].includes(wanted);
      if (!newer && !completes) continue;
      let photo = wanted;
      let missingPhoto = spot.missingPhoto;
      if (lacking) {
        if (sent) {
          await keepPhoto(wanted, sent);
          added.push(wanted);
        } else {
          photo = own?.photo;
          missingPhoto = wanted;
        }
      }
      if (own?.photo && own.photo !== photo) replaced.push(own.photo);
      renewed.push({ ...spot, photo, missingPhoto });
    }
    if (renewed.length) {
      // Read again: the photos took their time.
      const all = new Map(read().map(spot => [spot.id, spot]));
      renewed.forEach(spot => all.set(spot.id, spot));
      write([...all.values()].sort((a, b) => b.created - a.created));
    }
  } catch (error) {
    void removePhotos(added);
    throw error;
  }
  void removePhotos(replaced);
  return renewed.length;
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
