import type { ExpressionSpecification } from 'maplibre-gl';
import { getSpeciesById, type ForecastRegion } from '@/data/species';

/**
 * The habitat view: where a species can grow, next to the forecast's when. One
 * static raster tileset per species and area, spikes drawn offline from the model's
 * place part (range, host trees, soil, altitude, land cover) with no weather in it,
 * so the files change only when the model does. The colours are painted into the
 * tiles, which is why each theme has its own.
 */
export type MapView = 'forecast' | 'habitat';

// The version goes up when the tiles are redrawn: an app still in someone's cache
// keeps reading the set it was built for, never a mix of old and new.
// VITE_HABITAT_TILES_URL points a local build at tiles that are not on R2 yet.
const TILES =
  import.meta.env.VITE_HABITAT_TILES_URL || 'https://data.fung.es/habitat/v1';

export type HabitatArea = 'EU' | 'US' | 'ANZ';

/** Each area's forecast regions, folder on the tile host and data to credit. A
 *  species' heights are on one scale within an area, not across areas. */
export const HABITAT_AREAS: Record<
  HabitatArea,
  { regions: readonly ForecastRegion[]; folder: string; attribution: string }
> = {
  EU: {
    regions: ['NE', 'SE'],
    folder: 'EU',
    attribution:
      '© ESA WorldCover project 2021, European Tree Genus Map 2020, Copernicus Global Land Service 2019',
  },
  US: {
    regions: ['USE', 'USW'],
    folder: 'USA',
    attribution: '© ESA WorldCover project 2021, USDA Forest Service',
  },
  ANZ: {
    regions: ['ANZ'],
    folder: 'ANZ',
    attribution: '© ESA WorldCover project 2021, ABARES, Landcare Research',
  },
};

// The model has no range for these two, because they grow nearly everywhere: a
// habitat map of them would only show where the land is not farmed.
const WITHOUT_RANGE: ReadonlySet<string> = new Set(['dandelion', 'plantain']);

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
  !WITHOUT_RANGE.has(species) &&
  (getSpeciesById(species)?.forecastRegions?.includes(region) ?? false);

/** The areas `species` has a habitat map in. */
export const habitatAreas = (species: string): HabitatArea[] =>
  (Object.keys(HABITAT_AREAS) as HabitatArea[]).filter(area =>
    HABITAT_AREAS[area].regions.some(region => hasHabitatMap(species, region))
  );

const HABITAT_LAYER_PREFIX = 'habitat-';
const theme = (dark: boolean) => (dark ? 'dark' : 'light');
// Not `<species>_...`: the store takes any id starting with a species code for
// one of its score layers.
export const habitatLayerId = (
  species: string,
  area: HabitatArea,
  dark: boolean
): string => `${HABITAT_LAYER_PREFIX}${area}-${species}-${theme(dark)}`;
export const isHabitatLayer = (id: string): boolean =>
  id.startsWith(HABITAT_LAYER_PREFIX);
export const habitatTilesUrl = (
  species: string,
  area: HabitatArea,
  dark: boolean
): string =>
  `pmtiles://${TILES}/${HABITAT_AREAS[area].folder}/${species}-${theme(dark)}.pmtiles`;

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
