/**
 * Today's forecast at a point, read from the same tiles the map draws. The
 * tiles stop at zoom 8, so what a request gives away is an area about a hundred
 * kilometres wide, never the point.
 */
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { FileSource, PMTiles } from 'pmtiles';
import { getSpeciesById } from '@/data/species';
import type { FORECAST_REGIONS } from '@/lib/forecast';
import { hydrateOfflineSources } from '@/lib/offlineCache';
import { protocol } from '@/lib/pmtiles-protocol';
import { forecastRegionForCoordinate, REGION_BBOX } from '@/store/mapStore';

type Region = (typeof FORECAST_REGIONS)[number];

/** Where each region's forecast lies; the map styles name the same files
 *  (spot-scores.test.ts holds them together). */
export const FORECAST_TILES: Record<Region, string> = {
  ne: 'https://data.fung.es/EU/NE/ne_forecast_adv.pmtiles',
  se: 'https://data.fung.es/EU/SE/se_forecast_adv.pmtiles',
  use: 'https://data.fung.es/USA/USE/use_forecast_adv.pmtiles',
  usw: 'https://data.fung.es/USA/USW/usw_forecast_adv.pmtiles',
  anz: 'https://data.fung.es/ANZ/anz_forecast_adv.pmtiles',
  ru: 'https://data.fung.es/RU/ru_forecast_adv.pmtiles',
};
/** The deepest tiles there are, as the map draws them close up; further out the
 *  scores are averaged. A downloaded package stops one zoom earlier. */
const ZOOM = 8;
/** Nine in ten real finds lie in a patch (funges-lab,
 *  qa/forecast-shapes-2026-12-31); for the others, and where the scores are too
 *  low to draw one, the nearest patch this close counts. */
export const NEAREST_KM = 5;
const EARTH_KM = 40_075;

export interface SpotForecast {
  region: Region;
  /** Species id to today's score, 0-10. A species the patch does not name
   *  scores 0 there. */
  scores: Record<string, number>;
  /** The same for the last day of the forecast, where it differs. */
  lastDay: Record<string, number>;
}

interface XY {
  x: number;
  y: number;
}
interface Patch {
  rings: XY[][];
  properties: Record<string, unknown>;
}
interface Tile {
  zoom: number;
  extent: number;
  patches: Patch[];
}

/** The spot's tile, and where in it the spot lies (0-1). */
export function tilePosition(lat: number, lon: number, zoom = ZOOM) {
  const size = 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  const x = ((lon + 180) / 360) * size;
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size;
  return {
    column: Math.floor(x),
    row: Math.floor(y),
    x: x - Math.floor(x),
    y: y - Math.floor(y),
  };
}

function toSegment(p: XY, a: XY, b: XY) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const along =
    ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** From a point to a patch, 0 inside it. */
export function distanceTo(rings: XY[][], p: XY): number {
  let inside = false;
  let nearest = Infinity;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i];
      const b = ring[j];
      if (
        a.y > p.y !== b.y > p.y &&
        p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
      )
        inside = !inside;
      nearest = Math.min(nearest, toSegment(p, a, b));
    }
  return inside ? 0 : nearest;
}

/** A patch's scores: `<id>_score` for today, `<id>_score_d6` for the last day
 *  of the forecast. */
export const patchScores = (
  properties: Record<string, unknown>,
  suffix: '_score' | '_score_d6'
) =>
  Object.fromEntries(
    Object.entries(properties)
      .filter(([key]) => key.endsWith(suffix))
      .map(([key, value]) => [key.slice(0, -suffix.length), Number(value)])
  );

const tiles = new Map<string, Promise<Tile | null>>();

function loadTile(region: Region, lat: number, lon: number, day: string) {
  const { column, row } = tilePosition(lat, lon);
  const online = `${day}/${region}/${column}/${row}`;
  // Offline, what was read online still counts; back online, what came from a
  // download does not: it can be days old.
  const key = navigator.onLine ? online : `${online}/offline`;
  let tile = tiles.get(online) ?? tiles.get(key);
  if (!tile) {
    tile = readTile(region, lat, lon).catch((error: unknown) => {
      tiles.delete(key); // try again next time
      throw error;
    });
    tiles.set(key, tile);
  }
  return tile;
}

async function readTile(
  region: Region,
  lat: number,
  lon: number
): Promise<Tile | null> {
  const url = FORECAST_TILES[region];
  // The map's own reader when it has one: offline, a downloaded map package.
  const known = protocol.get(url);
  const outdated = navigator.onLine && known?.source instanceof FileSource;
  const source = known && !outdated ? known : new PMTiles(url);
  const zoom = Math.min(ZOOM, (await source.getHeader()).maxZoom);
  const { column, row } = tilePosition(lat, lon, zoom);
  const data = await source.getZxy(zoom, column, row);
  if (!data) return null;
  const layer = new VectorTile(new PbfReader(new Uint8Array(data.data))).layers[
    `${region}_forecast`
  ];
  if (!layer) return null;
  return {
    zoom,
    extent: layer.extent,
    patches: Array.from({ length: layer.length }, (_, i) => {
      const feature = layer.feature(i);
      return {
        rings: feature.loadGeometry(),
        properties: feature.properties,
      };
    }),
  };
}

/** The regions whose map can cover the place, the likeliest first. */
export function regionsAt(lat: number, lon: number): Region[] {
  const likely = forecastRegionForCoordinate([lon, lat]).toLowerCase();
  return (Object.keys(FORECAST_TILES) as Region[])
    .filter(region => {
      const [west, south, east, north] = REGION_BBOX[region];
      return lon >= west && lon <= east && lat >= south && lat <= north;
    })
    .sort((a, b) => Number(b === likely) - Number(a === likely));
}

/** The forecast of the nearest patch within NEAREST_KM; null where the map has
 *  none. Rejects when there is none in the tiles that could be reached and
 *  others could not. */
export async function forecastAt(
  lat: number,
  lon: number
): Promise<SpotForecast | null> {
  const day = new Date().toLocaleDateString('sv');
  let best: SpotForecast | null = null;
  let bestKm = NEAREST_KM;
  let unreached: unknown;
  for (const region of regionsAt(lat, lon)) {
    // Regions overlap, and offline only some of them are on the device.
    const tile = await loadTile(region, lat, lon, day).catch(
      (error: unknown) => {
        unreached = error;
        return null;
      }
    );
    if (!tile) continue;
    const { x, y } = tilePosition(lat, lon, tile.zoom);
    const at = { x: x * tile.extent, y: y * tile.extent };
    const tileKm =
      (EARTH_KM * Math.cos((lat * Math.PI) / 180)) / 2 ** tile.zoom;
    for (const patch of tile.patches) {
      const km = (distanceTo(patch.rings, at) / tile.extent) * tileKm;
      if (km > bestKm || (best && km === bestKm)) continue;
      bestKm = km;
      best = {
        region,
        scores: patchScores(patch.properties, '_score'),
        lastDay: patchScores(patch.properties, '_score_d6'),
      };
    }
    if (best && bestKm === 0) break;
  }
  if (!best && unreached) throw unreached;
  return best;
}

/** Every place's forecast by its key. A place whose tiles cannot be reached is
 *  left out, like one the map does not cover. */
export async function forecastsAt(
  places: { id: string; lat: number; lon: number }[]
): Promise<Map<string, SpotForecast>> {
  // Offline, the forecasts of the downloaded map packages stand in.
  await hydrateOfflineSources().catch(() => {});
  const found = await Promise.all(
    places.map(async ({ id, lat, lon }) => {
      const forecast = await forecastAt(lat, lon).catch(() => null);
      return forecast ? ([[id, forecast]] as const) : [];
    })
  );
  return new Map(found.flat());
}

/** The score of one of the app's species at a spot, today or on the last day of
 *  the forecast; null where the app has no forecast for it. */
export function scoreOf(
  id: string | undefined,
  forecast: SpotForecast | undefined,
  day: 'today' | 'last' = 'today'
): number | null {
  if (!id || !forecast) return null;
  const region = forecast.region.toUpperCase();
  if (!getSpeciesById(id)?.forecastRegions?.some(r => r === region))
    return null;
  const today = forecast.scores[id] ?? 0;
  return day === 'today' ? today : (forecast.lastDay[id] ?? today);
}
