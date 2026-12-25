import type { ExpressionSpecification } from 'maplibre-gl';
import type { ForecastRegion } from '@/data/species';

/**
 * The habitat view: where a species can grow, next to the forecast's when. One
 * static raster tileset per species, spikes drawn offline from the model's place
 * part (range, host trees, soil, altitude, land cover) with no weather in it, so
 * the files change only when the model does. The colours are painted into the
 * tiles, which is why each theme has its own.
 */
export type MapView = 'forecast' | 'habitat';

// VITE_HABITAT_TILES_URL points a local build at tiles that are not on R2 yet.
const TILES =
  import.meta.env.VITE_HABITAT_TILES_URL || 'https://data.fung.es/EU/habitat';

// ponytail: the species whose tiles are drawn; a manifest on R2 once there are many.
const HABITAT_SPECIES: ReadonlySet<string> = new Set([
  'boletus',
  'mushroom',
  'black_chant',
  'liberty_cap',
]);
const HABITAT_REGIONS: ReadonlySet<ForecastRegion> = new Set(['NE', 'SE']);

export const HABITAT_ATTRIBUTION =
  '© ESA WorldCover project 2021, European Tree Genus Map 2020';

/** How far the map zooms in on a habitat: past it the model has nothing finer to
 *  show. */
export const HABITAT_MAX_ZOOM = 9;

// The deepest zoom in the tiles, 512 px each.
const HABITAT_TILE_ZOOM = 9;

/** Where a tile pixel gets bigger than a screen pixel the columns are enlarged as
 *  they are, with their straight edges; smoothed they would go out of focus. */
export const habitatResampling = (
  pixelRatio: number
): ExpressionSpecification => [
  'step',
  ['zoom'],
  'linear',
  HABITAT_TILE_ZOOM - Math.log2(pixelRatio),
  'nearest',
];

/** Whether `species` has a habitat map in the region the map is centred on. */
export const hasHabitatMap = (
  species: string | null,
  region: ForecastRegion
): species is string =>
  species !== null &&
  HABITAT_SPECIES.has(species) &&
  HABITAT_REGIONS.has(region);

const HABITAT_LAYER_PREFIX = 'habitat-';
// Not `<species>_...`: the store takes any id starting with a species code for
// one of its score layers.
export const habitatLayerId = (species: string, dark: boolean): string =>
  `${HABITAT_LAYER_PREFIX}${species}-${dark ? 'night' : 'ember'}`;
export const isHabitatLayer = (id: string): boolean =>
  id.startsWith(HABITAT_LAYER_PREFIX);
export const habitatTilesUrl = (species: string, dark: boolean): string =>
  `pmtiles://${TILES}/${habitatLayerId(species, dark)}.pmtiles`;

// The colours the tiles are painted with, low to high: the score ramp down to its
// burgundy and on to near black on the light themes, ember to gold on the dark
// ones. Under the lowest nothing is drawn and the basemap shows.
const HABITAT_RAMP = {
  ember: [
    [0, '#f7c99c'],
    [14, '#f6b988'],
    [27, '#ef9562'],
    [42, '#e0603b'],
    [58, '#c02a35'],
    [74, '#800020'],
    [88, '#4a0a26'],
    [100, '#25091c'],
  ],
  night: [
    [0, '#8a3b2f'],
    [14, '#a34632'],
    [27, '#c75a3a'],
    [42, '#e67a3f'],
    [58, '#f79a3a'],
    [74, '#ffc84f'],
    [88, '#ffe9a0'],
    [100, '#fffbe8'],
  ],
} as const;

export const habitatGradientCss = (dark: boolean): string =>
  `linear-gradient(to right, ${HABITAT_RAMP[dark ? 'night' : 'ember']
    .map(([at, colour]) => `${colour} ${at}%`)
    .join(', ')})`;
