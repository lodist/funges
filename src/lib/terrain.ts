/**
 * The land's heights, for the map's 3D view, built for every region by
 * scripts/build_height_tiles.py: one file per map tile of zoom 4, as Cloudflare
 * keeps no file over 512 MB.
 */
import type {
  AddProtocolAction,
  HillshadeLayerSpecification,
  RasterDEMSourceSpecification,
} from 'maplibre-gl';
import { protocol } from '@/lib/pmtiles-protocol';
import { HILLSHADE_LAYER_ID, REGION_BBOX } from '@/store/mapStore';

const HEIGHTS =
  import.meta.env.VITE_TERRAIN_TILES_URL ||
  'https://data.fung.es/basemap/heights_z10';
const FILE_ZOOM = 4;

export const TERRAIN_SOURCE_ID = 'terrain';
export const TERRAIN_SOURCE: RasterDEMSourceSpecification = {
  type: 'raster-dem',
  tiles: ['heights://{z}/{x}/{y}'],
  minzoom: 6,
  maxzoom: 10,
  encoding: 'terrarium',
  tileSize: 256,
};

/** The `pmtiles://` address of a `heights://<z>/<x>/<y>` tile, in the file it lies in. */
export function heightTileUrl(url: string): string {
  const [z, x, y] = url.replace('heights://', '').split('/').map(Number);
  const fileX = x >> (z - FILE_ZOOM);
  const fileY = y >> (z - FILE_ZOOM);
  return `pmtiles://${HEIGHTS}/${fileX}_${fileY}.pmtiles/${z}/${x}/${y}`;
}

/** MapLibre's handler for `heights://`. */
export const heightsProtocol: AddProtocolAction = (request, abort) =>
  protocol.tilev4({ ...request, url: heightTileUrl(request.url) }, abort);

/** Raised land shows its shape by its shadows. The relief's picture of them only
 *  covers Europe and the US (scripts/build_hillshade_tiles.py); in the other
 *  regions the map draws them from the heights. */
export const SHADOWS = Object.entries({
  anz: REGION_BBOX.anz,
  ru: [REGION_BBOX.ne[2], ...REGION_BBOX.ru.slice(1)],
}).map(([region, bounds]) => ({
  id: `${HILLSHADE_LAYER_ID}_${region}`,
  source: {
    ...TERRAIN_SOURCE,
    bounds: bounds as RasterDEMSourceSpecification['bounds'],
  },
}));

/** As dark as the relief's picture at this opacity. */
export const shadowPaint = (
  opacity: number
): HillshadeLayerSpecification['paint'] => ({
  'hillshade-method': 'basic',
  'hillshade-exaggeration': 0.25,
  'hillshade-illumination-anchor': 'map',
  'hillshade-shadow-color': `rgba(0, 0, 0, ${opacity})`,
  'hillshade-highlight-color': 'rgba(0, 0, 0, 0)',
});

/** Further out even the Alps are flat. */
const MIN_ZOOM = 7;

/** Whether the map has heights to show where it looks. */
export const hasTerrain = ([lng, lat]: [number, number], zoom: number) =>
  zoom >= MIN_ZOOM &&
  Object.values(REGION_BBOX).some(
    ([west, south, east, north]) =>
      lng >= west && lat >= south && lng <= east && lat <= north
  );

/** Zoomed out past where 3D is on offer, it ends. The margin is for the land
 *  itself: raised at just that zoom, it moves the camera by a hair. */
export const isTooFarFor3D = (zoom: number) => zoom < MIN_ZOOM - 0.1;
