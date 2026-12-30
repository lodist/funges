import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const fields: SpotFields = {
  lat: 46.3123456789,
  lon: 8.9,
  name: ' Beech wood ',
  note: '',
  species: [
    { id: 'mushroom', found: ['2026-09-01', '2026-10-03', '2026-09-01'] },
    { name: 'Orange thing', found: [] },
  ],
};

beforeEach(() => {
  localStorage.clear();
  reset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('my spots', () => {
  it('keeps a spot on the device, tidied', () => {
    const spot = saveSpot(fields);
    reset(); // as after a reload
    expect(spots()).toEqual([spot]);
    expect(spot).toMatchObject({
      lat: 46.312346,
      name: 'Beech wood',
      species: [
        { id: 'mushroom', found: ['2026-10-03', '2026-09-01'] },
        { name: 'Orange thing', found: [] },
      ],
    });
  });

  it('changes a spot in place and deletes it', () => {
    const first = saveSpot(fields);
    const second = saveSpot({ ...fields, name: 'Second' });
    const changed = saveSpot({ ...fields, name: 'Renamed' }, first.id);
    expect(changed).toMatchObject({ id: first.id, created: first.created });
    expect(spots().map(spot => spot.name)).toEqual(['Second', 'Renamed']);
    removeSpot(second.id);
    expect(spots().map(spot => spot.id)).toEqual([first.id]);
  });

  it('keeps a spot another tab saved in the meantime', () => {
    saveSpot(fields);
    const other = { ...spots()[0], id: 'other' };
    localStorage.setItem('my-spots', JSON.stringify([other]));
    saveSpot({ ...fields, name: 'Mine' });
    expect(spots().map(spot => spot.name)).toEqual(['Mine', 'Beech wood']);
  });

  it('leaves out stored entries without a usable place', () => {
    expect(toSpot({ id: 'a', lat: 91, lon: 0 })).toBeNull();
    expect(toSpot({ id: 'a', lat: '46', lon: 8 })).toBeNull();
    expect(toSpot(null)).toBeNull();
    localStorage.setItem(
      'my-spots',
      JSON.stringify([null, { id: 'a', lat: 46, lon: 8, species: 'x' }])
    );
    reset();
    expect(spots()).toMatchObject([{ id: 'a', name: '', species: [] }]);
  });

  it('makes room by dropping the forecast copy, and says so when it cannot', () => {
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
    saveSpot(fields);
    expect(spots()).toHaveLength(1);

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => saveSpot(fields)).toThrow(SpotsNotSavedError);
    expect(spots()).toHaveLength(1);
  });
});

describe('the spots file', () => {
  it('brings everything back on another device', () => {
    saveSpot(fields);
    const before = spots();
    const file = spotsToFile(before, spot => spot.name);
    expect(JSON.parse(file).features[0]).toMatchObject({
      geometry: { type: 'Point', coordinates: [8.9, 46.312346] },
      properties: { name: 'Beech wood' },
    });
    localStorage.clear();
    reset();
    expect(importSpots(spotsFromFile(file))).toBe(1);
    expect(spots()).toEqual(before);
    expect(importSpots(spotsFromFile(file))).toBe(0);
  });

  it('keeps the newer copy of a spot and removes nothing', () => {
    vi.useFakeTimers({ now: 1000 });
    const spot = saveSpot(fields);
    const file = spotsToFile(spots(), () => '');
    vi.setSystemTime(2000);
    saveSpot({ ...fields, name: 'Newer here' }, spot.id);
    saveSpot({ ...fields, name: 'Only here' });
    expect(importSpots(spotsFromFile(file))).toBe(0);
    expect(spots().map(s => s.name)).toEqual(['Only here', 'Newer here']);
  });

  it('refuses a file that is not ours', () => {
    expect(() => spotsFromFile('not json')).toThrow();
    expect(() => spotsFromFile('null')).toThrow();
    expect(() => spotsFromFile('{"features":[{"type":"Feature"}]}')).toThrow();
  });
});
