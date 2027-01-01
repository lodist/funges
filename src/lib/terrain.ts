/**
 * The land's heights, for the map's 3D view. The file is built by
 * scripts/build_height_tiles.py and only covers the Alps so far.
 */
import type { RasterDEMSourceSpecification } from 'maplibre-gl';

const TERRAIN_TILES =
  import.meta.env.VITE_TERRAIN_TILES_URL ||
  'https://data.fung.es/basemap/heights_alps_z10.pmtiles';

export const TERRAIN_SOURCE_ID = 'terrain';
export const TERRAIN_SOURCE: RasterDEMSourceSpecification = {
  type: 'raster-dem',
  url: `pmtiles://${TERRAIN_TILES}`,
  encoding: 'terrarium',
  tileSize: 256,
};

/** West, south, east, north: where the map can be seen in 3D. Half a degree and
 *  more inside the file's own box, past which the land drops to the sea. */
const TERRAIN_AREA = [5.2, 43.6, 16.2, 48.3];

/** Further out even the Alps are flat. */
const MIN_ZOOM = 7;

/** Whether the map has heights to show where it looks. */
export const hasTerrain = ([lng, lat]: [number, number], zoom: number) =>
  zoom >= MIN_ZOOM &&
  lng >= TERRAIN_AREA[0] &&
  lat >= TERRAIN_AREA[1] &&
  lng <= TERRAIN_AREA[2] &&
  lat <= TERRAIN_AREA[3];

/** Zoomed out past where 3D is on offer, it ends. The margin is for the land
 *  itself: raised at just that zoom, it moves the camera by a hair. */
export const isTooFarFor3D = (zoom: number) => zoom < MIN_ZOOM - 0.1;
