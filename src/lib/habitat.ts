import type { ExpressionSpecification } from 'maplibre-gl';
import type { ForecastRegion } from '@/data/species';

/**
 * The habitat view: where a species can grow, next to the forecast's when. One
 * static raster tileset per species, a relief drawn offline from the model's
 * place part (range, host trees, soil, altitude, land cover) with no weather in
 * it, so the files change only when the model does. The relief is painted into
 * the tiles, which is why each theme has its own.
 */
export type MapView = 'forecast' | 'habitat';

// VITE_HABITAT_TILES_URL points a local build at tiles that are not on R2 yet.
const TILES =
  import.meta.env.VITE_HABITAT_TILES_URL || 'https://data.fung.es/EU/habitat';

// ponytail: the species whose tiles are drawn; a manifest on R2 once there are many.
const HABITAT_SPECIES: ReadonlySet<string> = new Set([
  'mushroom',
  'black_chant',
  'liberty_cap',
]);
const HABITAT_REGIONS: ReadonlySet<ForecastRegion> = new Set(['NE', 'SE']);

export const HABITAT_ATTRIBUTION =
  '© ESA WorldCover project 2021, European Tree Genus Map 2020';

/** Solid down to a district, then thinner: past that the model has nothing finer
 *  to show, and the roads under it are what the reader needs. */
export const HABITAT_OPACITY: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  8,
  1,
  10,
  0.7,
  12,
  0.25,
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

// The colours the tiles are painted with, low to high: the score ramp's cream to
// burgundy on the light themes, gold on ink on the dark ones.
const HABITAT_RAMP = {
  ember: [
    [0, '#fdf8f0'],
    [14, '#f8d3b0'],
    [27, '#f2a673'],
    [42, '#e4673f'],
    [58, '#c02a35'],
    [74, '#800020'],
    [100, '#170a22'],
  ],
  night: [
    [0, '#2a3050'],
    [14, '#5c4a72'],
    [27, '#99566f'],
    [42, '#dd6f4c'],
    [58, '#f79a3a'],
    [74, '#ffc84f'],
    [100, '#fffbe8'],
  ],
} as const;

export const habitatGradientCss = (dark: boolean): string =>
  `linear-gradient(to right, ${HABITAT_RAMP[dark ? 'night' : 'ember']
    .map(([at, colour]) => `${colour} ${at}%`)
    .join(', ')})`;
