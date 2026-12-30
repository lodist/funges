import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { photoFromText } from '@/lib/spot-photos';
import {
  importSpots,
  removeSpot,
  reset,
  saveSpot,
  spots,
  spotsFromFile,
  spotsToFile,
  SpotsNotSavedError,
  toSpot,
  type SpotFields,
} from '@/lib/spots';

// jsdom has no IndexedDB; e2e/spots.spec.ts covers the real one.
const kept = vi.hoisted(() => ({
  photos: new Map<string, Blob>(),
  full: false,
}));
vi.mock('@/lib/spot-photos', async original => ({
  ...(await original<typeof import('@/lib/spot-photos')>()),
  putPhoto: async (id: string, photo: Blob) => {
    if (kept.full) throw new Error('full');
    kept.photos.set(id, photo);
  },
  readPhoto: async (id: string) => kept.photos.get(id) ?? null,
  removePhotos: async (ids: string[]) => {
    ids.forEach(id => kept.photos.delete(id));
  },
}));
const photo = (content = 'x') =>
  photoFromText(`data:image/jpeg;base64,${btoa(content)}`)!;

const fields: SpotFields = {
  lat: 46.3123456789,
  lon: 8.9,
  species: { id: 'mushroom' },
  found: '2026-10-03',
  note: ' Beech wood ',
};

beforeEach(() => {
  localStorage.clear();
  reset();
  kept.photos.clear();
  kept.full = false;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('my spots', () => {
  it('keeps a spot on the device, tidied', async () => {
    const spot = await saveSpot(fields);
    reset(); // as after a reload
    expect(spots()).toEqual([spot]);
    expect(spot).toMatchObject({
      lat: 46.312346,
      species: { id: 'mushroom' },
      found: '2026-10-03',
      note: 'Beech wood',
    });
  });

  it('changes a spot in place and deletes it', async () => {
    const first = await saveSpot(fields);
    const second = await saveSpot({ ...fields, note: 'Second' });
    const changed = await saveSpot({ ...fields, note: 'Renamed' }, first.id);
    expect(changed).toMatchObject({ id: first.id, created: first.created });
    expect(spots().map(spot => spot.note)).toEqual(['Second', 'Renamed']);
    await removeSpot(second.id);
    expect(spots().map(spot => spot.id)).toEqual([first.id]);
  });

  it('keeps a spot another tab saved in the meantime', async () => {
    await saveSpot(fields);
    const other = { ...spots()[0], id: 'other' };
    localStorage.setItem('my-spots', JSON.stringify([other]));
    await saveSpot({ ...fields, note: 'Mine' });
    expect(spots().map(spot => spot.note)).toEqual(['Mine', 'Beech wood']);
  });

  it('leaves out stored entries without a usable place', async () => {
    expect(toSpot({ id: 'a', lat: 91, lon: 0 })).toBeNull();
    expect(toSpot({ id: 'a', lat: '46', lon: 8 })).toBeNull();
    expect(toSpot(null)).toBeNull();
    localStorage.setItem(
      'my-spots',
      JSON.stringify([null, { id: 'a', lat: 46, lon: 8, species: 'x' }])
    );
    reset();
    expect(spots()).toMatchObject([{ id: 'a', note: '', species: null }]);
  });

  it('keeps the first species of a spot from the first staging version', async () => {
    const created = new Date(2026, 11, 30, 9).getTime();
    expect(
      toSpot({
        id: 'a',
        lat: 46,
        lon: 8,
        species: [{ id: 'mushroom', found: [] }, { name: 'Orange thing' }],
        created,
      })
    ).toMatchObject({ species: { id: 'mushroom' }, found: '2026-12-30' });
  });

  it('makes room by dropping the forecast copy, and says so when it cannot', async () => {
    localStorage.setItem('worth-foraging-now:v1', 'a megabyte');
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key,
      value
    ) {
      if (this.getItem('worth-foraging-now:v1')) throw new Error('full');
      set.call(this, key, value);
    });
    await saveSpot(fields);
    expect(spots()).toHaveLength(1);

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    await expect(saveSpot(fields)).rejects.toThrow(SpotsNotSavedError);
    expect(spots()).toHaveLength(1);
  });
});

describe('the photo of a spot', () => {
  it('goes when it is replaced and when the spot goes', async () => {
    const spot = await saveSpot({ ...fields, photo: photo() });
    expect([...kept.photos.keys()]).toEqual([spot.photo]);
    const same = await saveSpot({ ...fields, photo: spot.photo }, spot.id);
    expect(same.photo).toBe(spot.photo);
    const next = await saveSpot({ ...fields, photo: photo('y') }, spot.id);
    expect([...kept.photos.keys()]).toEqual([next.photo]);
    await removeSpot(spot.id);
    expect(kept.photos.size).toBe(0);
  });

  it('is not left behind when the spot cannot be kept, nor the other way round', async () => {
    kept.full = true;
    await expect(saveSpot({ ...fields, photo: photo() })).rejects.toThrow(
      SpotsNotSavedError
    );
    expect(spots()).toEqual([]);
    kept.full = false;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    await expect(saveSpot({ ...fields, photo: photo() })).rejects.toThrow(
      SpotsNotSavedError
    );
    expect(kept.photos.size).toBe(0);
  });

  it('comes along in the file, or stays out of it', async () => {
    const spot = await saveSpot({ ...fields, photo: photo() });
    const full = await spotsToFile(spots(), () => '', true);
    const light = await spotsToFile(spots(), () => '', false);
    expect(light).not.toContain('base64');

    // Another device: first without the photo, then the photo after all.
    localStorage.clear();
    kept.photos.clear();
    reset();
    expect(await importSpots(spotsFromFile(light))).toBe(1);
    expect(spots()[0].photo).toBeUndefined();
    expect(await importSpots(spotsFromFile(full))).toBe(1);
    expect(spots()[0].photo).toBe(spot.photo);
    expect(kept.photos.get(spot.photo!)?.size).toBe(1);
    expect(await importSpots(spotsFromFile(full))).toBe(0);
  });

  it('stays when a newer copy of the spot comes without photos', async () => {
    vi.useFakeTimers({ now: 1000 });
    const spot = await saveSpot({ ...fields, photo: photo() });
    const newer = { ...spot, note: 'Newer', updated: 2000, photo: 'elsewhere' };
    const file = await spotsToFile([newer], () => '', false);
    expect(await importSpots(spotsFromFile(file))).toBe(1);
    expect(spots()).toMatchObject([{ note: 'Newer', photo: spot.photo }]);
    expect(kept.photos.has(spot.photo!)).toBe(true);
  });

  it('takes nothing but a picture from a file', () => {
    expect(photoFromText('data:text/html;base64,PGI+')).toBeNull();
    expect(photoFromText('data:image/svg+xml;base64,PGI+')).toBeNull();
    expect(photoFromText('data:image/jpeg;base64,%%')).toBeNull();
    expect(photoFromText(undefined)).toBeNull();
  });
});

describe('the spots file', () => {
  it('brings everything back on another device', async () => {
    await saveSpot(fields);
    const before = spots();
    const file = await spotsToFile(before, spot => spot.note, true);
    expect(JSON.parse(file).features[0]).toMatchObject({
      geometry: { type: 'Point', coordinates: [8.9, 46.312346] },
      properties: { name: 'Beech wood' },
    });
    localStorage.clear();
    reset();
    expect(await importSpots(spotsFromFile(file))).toBe(1);
    expect(spots()).toEqual(before);
    expect(await importSpots(spotsFromFile(file))).toBe(0);
  });

  it('keeps the newer copy of a spot and removes nothing', async () => {
    vi.useFakeTimers({ now: 1000 });
    const spot = await saveSpot(fields);
    const file = await spotsToFile(spots(), () => '', true);
    vi.setSystemTime(2000);
    await saveSpot({ ...fields, note: 'Newer here' }, spot.id);
    await saveSpot({ ...fields, note: 'Only here' });
    expect(await importSpots(spotsFromFile(file))).toBe(0);
    expect(spots().map(s => s.note)).toEqual(['Only here', 'Newer here']);
  });

  it('refuses a file that is not ours', async () => {
    expect(() => spotsFromFile('not json')).toThrow();
    expect(() => spotsFromFile('null')).toThrow();
    expect(() => spotsFromFile('{"features":[{"type":"Feature"}]}')).toThrow();
  });
});
