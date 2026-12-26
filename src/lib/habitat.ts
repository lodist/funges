import type { ExpressionSpecification } from 'maplibre-gl';
import { getSpeciesById, type ForecastRegion } from '@/data/species';
import { HABITAT_RAMP, type HabitatPalette } from '@/lib/habitat-painter';

/**
 * The habitat view: where a species can grow, next to the forecast's when. One
 * static file per species and area with the heights of its spikes, from the model's
 * place part (range, host trees, soil, altitude, land cover) with no weather in it,
 * so the files change only when the model does. The app paints the tiles from the
 * heights as they come into view (habitat-painter.ts), in the colours of the theme.
 */
export type MapView = 'forecast' | 'habitat';

// The version goes up when the files are made again: an app still in someone's cache
// keeps reading the set it was built for, never a mix of old and new.
// VITE_HABITAT_TILES_URL points a local build at files that are not on R2 yet.
const FILES =
  import.meta.env.VITE_HABITAT_TILES_URL || 'https://data.fung.es/habitat/v2';

export type HabitatArea = 'EU' | 'US' | 'ANZ';

/** Each area's forecast regions, folder on the tile host, bounds and data to credit.
 *  A species' heights are on one scale within an area, not across areas. */
export const HABITAT_AREAS: Record<
  HabitatArea,
  {
    regions: readonly ForecastRegion[];
    folder: string;
    bounds: [west: number, south: number, east: number, north: number];
    attribution: string;
  }
> = {
  EU: {
    regions: ['NE', 'SE'],
    folder: 'EU',
    bounds: [-25, 33.6, 45, 71.4],
    attribution:
      '© ESA WorldCover project 2021, European Tree Genus Map 2020, Copernicus Global Land Service 2019',
  },
  US: {
    regions: ['USE', 'USW'],
    folder: 'USA',
    bounds: [-125.3, 24.3, -66.6, 49.7],
    attribution: '© ESA WorldCover project 2021, USDA Forest Service',
  },
  ANZ: {
    regions: ['ANZ'],
    folder: 'ANZ',
    bounds: [113.8, -47.9, 179, -11.8],
    attribution: '© ESA WorldCover project 2021, ABARES, Landcare Research',
  },
};

// The model has no range for these two, because they grow nearly everywhere: a
// habitat map of them would only show where the land is not farmed.
const WITHOUT_RANGE: ReadonlySet<string> = new Set(['dandelion', 'plantain']);

// Staging only: porcini in Europe is the one height file made so far.
const ON_TRIAL = (species: string, region: ForecastRegion) =>
  species === 'mushroom' && (region === 'NE' || region === 'SE');

/** How far the map zooms in on a habitat: past it the model has nothing finer to
 *  show. */
export const HABITAT_MAX_ZOOM = 9;

/** The tiles painted, 512 px each. */
export const HABITAT_TILE_ZOOMS = { minzoom: 3, maxzoom: 9 };

/** Where a tile pixel gets bigger than a screen pixel the columns are enlarged as
 *  they are, with their straight edges; smoothed they would go out of focus. */
export const habitatResampling = (
  pixelRatio: number
): ExpressionSpecification => [
  'step',
  ['zoom'],
  'linear',
  HABITAT_TILE_ZOOMS.maxzoom - Math.log2(pixelRatio),
  'nearest',
];

/** Whether `species` has a habitat map in the region the map is centred on. */
export const hasHabitatMap = (
  species: string | null,
  region: ForecastRegion
): species is string =>
  species !== null &&
  !WITHOUT_RANGE.has(species) &&
  ON_TRIAL(species, region) &&
  (getSpeciesById(species)?.forecastRegions?.includes(region) ?? false);

/** The areas `species` has a habitat map in. */
export const habitatAreas = (species: string): HabitatArea[] =>
  (Object.keys(HABITAT_AREAS) as HabitatArea[]).filter(area =>
    HABITAT_AREAS[area].regions.some(region => hasHabitatMap(species, region))
  );

const HABITAT_LAYER_PREFIX = 'habitat-';
const theme = (dark: boolean) => (dark ? 'dark' : 'light');
const palette = (dark: boolean): HabitatPalette => (dark ? 'night' : 'ember');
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
  `habitat://${palette(dark)}/{z}/{x}/{y}/${FILES}/${HABITAT_AREAS[area].folder}/${species}.pmtiles`;

export const habitatGradientCss = (dark: boolean): string =>
  `linear-gradient(to right, ${HABITAT_RAMP[palette(dark)]
    .map(([at, colour]) => `${colour} ${at}%`)
    .join(', ')})`;
