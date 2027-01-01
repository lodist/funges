import { readdirSync, readFileSync } from 'node:fs';
import { FileSource, type PMTiles } from 'pmtiles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FORECAST_REGIONS } from '@/lib/forecast';
import { protocol } from '@/lib/pmtiles-protocol';
import {
  distanceTo,
  FORECAST_TILES,
  forecastAt,
  regionsAt,
  scoreOf,
  tilePosition,
  patchScores,
  type SpotForecast,
} from '@/lib/spot-scores';

// A tile here is just its patch's scores, as JSON.
vi.mock('@mapbox/vector-tile', () => ({
  VectorTile: class {
    layers: Record<string, unknown>;
    constructor({ buf }: { buf: Uint8Array }) {
      const { region, properties } = JSON.parse(new TextDecoder().decode(buf));
      const feature = { loadGeometry: () => [everywhere], properties };
      this.layers = {
        [`${region}_forecast`]: {
          extent: 10,
          length: 1,
          feature: () => feature,
        },
      };
    }
  },
}));
const net = vi.hoisted(() => ({
  read: async (_url: string): Promise<{ data: ArrayBuffer } | undefined> => {
    throw new Error('no network');
  },
}));
vi.mock('pmtiles', async original => ({
  ...(await original<typeof import('pmtiles')>()),
  PMTiles: class {
    constructor(private url: string) {}
    getHeader = async () => ({ maxZoom: 8 });
    getZxy = () => net.read(this.url);
  },
}));
const everywhere = vi.hoisted(() => [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
  { x: 0, y: 0 },
]);
const tile = (region: string, mushroom_score: number) => ({
  data: new TextEncoder().encode(
    JSON.stringify({ region, properties: { mushroom_score } })
  ).buffer as ArrayBuffer,
});
const connection = (onLine: boolean) =>
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(onLine);
/** A downloaded package's forecast of a region: no tiles at the last zoom. */
const download = (region: 'se' | 'ne', score: number) =>
  protocol.tiles.set(FORECAST_TILES[region], {
    source: new FileSource(new File([], FORECAST_TILES[region])),
    getHeader: async () => ({ maxZoom: 7 }),
    getZxy: async (zoom: number) =>
      zoom === 7 ? tile(region, score) : undefined,
  } as unknown as PMTiles);

const square = [
  [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
    { x: 0, y: 0 },
  ],
];
afterEach(() => {
  vi.restoreAllMocks();
  protocol.tiles.clear();
});

describe('the forecast at a spot', () => {
  it('offline, reads the regions on the device when others are not', async () => {
    connection(false);
    download('se', 7);
    // Romania: Europe's map and Russia's both reach it.
    expect(regionsAt(45.5, 25.5)).toEqual(expect.arrayContaining(['se', 'ru']));
    expect((await forecastAt(45.5, 25.5))?.scores).toEqual({ mushroom: 7 });
    // Nothing on the device: unknown, not "no forecast here".
    await expect(forecastAt(44, -72)).rejects.toThrow('no network');
  });

  it('back online, reads the forecast anew', async () => {
    const online = connection(false);
    download('se', 7);
    expect((await forecastAt(41.9, 12.5))?.scores).toEqual({ mushroom: 7 });
    online.mockReturnValue(true);
    vi.spyOn(net, 'read').mockImplementation(async url =>
      url === FORECAST_TILES.se ? tile('se', 3) : undefined
    );
    expect((await forecastAt(41.9, 12.5))?.scores).toEqual({ mushroom: 3 });
    // And offline again, the newer one still counts.
    online.mockReturnValue(false);
    expect((await forecastAt(41.9, 12.5))?.scores).toEqual({ mushroom: 3 });
  });

  it('reads the files the map draws', () => {
    const styles = readdirSync('public').filter(name =>
      /^funges_style.*\.json$/.test(name)
    );
    expect(styles.length).toBeGreaterThan(0);
    expect(Object.keys(FORECAST_TILES)).toEqual([...FORECAST_REGIONS]);
    for (const style of styles) {
      const source = readFileSync(`public/${style}`, 'utf8');
      for (const url of Object.values(FORECAST_TILES))
        expect(source, style).toContain(`"pmtiles://${url}"`);
    }
  });

  it('finds the tile of a place, and the place in it', () => {
    expect(tilePosition(0, 0)).toEqual({ column: 128, row: 128, x: 0, y: 0 });
    // Bellinzona: 8/134/90.
    expect(tilePosition(46.19, 9.02)).toMatchObject({ column: 134, row: 90 });
  });

  it('measures the distance to a patch, 0 inside, holes left out', () => {
    expect(distanceTo(square, { x: 5, y: 5 })).toBe(0);
    expect(distanceTo(square, { x: 13, y: 14 })).toBe(5);
    const hole = [
      { x: 2, y: 2 },
      { x: 8, y: 2 },
      { x: 8, y: 8 },
      { x: 2, y: 8 },
      { x: 2, y: 2 },
    ];
    expect(distanceTo([...square, hole], { x: 5, y: 5 })).toBe(3);
  });

  it("takes today's scores, not day 6's", () => {
    expect(
      patchScores(
        { mushroom_score: 7.2, mushroom_score_d6: 3, name: 'x' },
        '_score'
      )
    ).toEqual({ mushroom: 7.2 });
  });

  it('looks in the likeliest region first', () => {
    expect(regionsAt(46.19, 9.02)).toContain('se');
    expect(regionsAt(44, -72)).toEqual(['use', 'usw']);
    expect(regionsAt(44, -123)).toEqual(['usw', 'use']);
    expect(regionsAt(0, -150)).toEqual([]);
  });

  it('scores only listed species, and only where they are forecast', () => {
    const forecast: SpotForecast = {
      region: 'se',
      scores: { mushroom: 7.2 },
      lastDay: { mushroom: 3 },
    };
    expect(scoreOf('mushroom', forecast)).toBe(7.2);
    // Forecast in the region, not named by the patch: 0 there.
    expect(scoreOf('mushroom', { region: 'se', scores: {}, lastDay: {} })).toBe(
      0
    );
    expect(scoreOf('mushroom', undefined)).toBeNull();
    expect(scoreOf(undefined, forecast)).toBeNull();
    expect(scoreOf('not-a-species', forecast)).toBeNull();
  });
});
