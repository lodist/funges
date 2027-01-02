import { SPOT_KINDS, type SpotKind } from '@/lib/spot-kinds';
import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import type {
  ExpressionSpecification,
  LngLatBounds,
  Map as MapLibreMap,
} from 'maplibre-gl';
import {
  DEFAULT_MAP_SPECIES,
  getSpeciesOptions,
  isMapSpecies,
  SPECIES_DATA,
  type ForecastRegion,
  type SpeciesOption,
} from '@/data/species';
import { GENERATED_REGION_BOUNDARIES } from '@/generated/species-catalog';
import {
  setForecastFraction,
  forecastNumberField,
  forecastOpacity,
  FORECAST_DAYS,
} from '@/lib/forecast';
import type { RegionId } from '@/lib/data';
import {
  fetchInSeasonLists,
  IN_SEASON_CODE,
  type InSeasonList,
  type InSeasonLists,
} from '@/lib/in-season';
import { inRussia } from '@/lib/region-outline';
import {
  HABITAT_AREAS,
  habitatAreas,
  habitatLayerId,
  hasHabitatMap,
  isHabitatLayer,
  type MapView,
} from '@/lib/habitat';
import {
  SPECTACLES,
  bloomFillColor,
  bloomInSeason,
  spectacleOfLayer,
  unixDay,
  type BloomRegion,
} from '@/lib/bloom';

export interface MapViewport {
  latitude: number;
  longitude: number;
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface ForagingSpot {
  id: string;
  name: string;
  description: string;
  coordinates: [number, number];
  type: 'mushroom' | 'berry' | 'herb' | 'nut';
  season: string[];
  confidence: number;
  lastUpdated: string;
}

export interface MapState {
  // Map configuration
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
  mapStyle: string;

  // User location
  userLocation: [number, number] | null;
  userLocationError: string | null;

  // Foraging data
  foragingSpots: ForagingSpot[];
  selectedSpot: ForagingSpot | null;

  // Species selection
  selectedSpecies: string | null;
  speciesOptions: SpeciesOption[];
  forecastRegion: ForecastRegion; // derived from `center`, drives speciesOptions
  /** What is in season, region by region; null until it is here. */
  inSeason: InSeasonLists | null;
  // Whether the last layer pass drew the selection anywhere in view. The
  // selection outlives region changes, so this, not the region's list, is what
  // says the map is empty for it.
  selectedSpeciesOnMap: boolean;
  speciesDisplayMap: Record<string, string>;

  // Layer visibility
  darkLayersVisible: boolean; // true when the active style is a dark one
  mapStyleIndex: number; // index into MAP_STYLES (set via setMapStyleIndex)
  numbersLayersVisible: boolean;
  hillshadeVisible: boolean; // terrain relief shading under the score fills
  spotsVisible: boolean; // the pins of My spots
  spotKindsHidden: SpotKind[]; // the kinds left out while they show
  activeDay: number; // 0 = today; 1..6 = forecast
  // The view the user asked for. What is on the map is habitatShown(): a species
  // or region without a habitat map shows its forecast, and the choice waits.
  mapView: MapView;

  // UI state
  isLoading: boolean;
  error: string | null;
  showUserLocation: boolean;

  // Map reference for layer management
  mapRef: MapLibreMap | null;

  // Actions
  setCenter: (center: [number, number]) => void;
  setZoom: (zoom: number) => void;
  setBearing: (bearing: number) => void;
  setPitch: (pitch: number) => void;
  setMapStyle: (style: string) => void;
  setUserLocation: (location: [number, number] | null) => void;
  setUserLocationError: (error: string | null) => void;
  setForagingSpots: (spots: ForagingSpot[]) => void;
  addForagingSpot: (spot: ForagingSpot) => void;
  updateForagingSpot: (id: string, updates: Partial<ForagingSpot>) => void;
  removeForagingSpot: (id: string) => void;
  setSelectedSpot: (spot: ForagingSpot | null) => void;
  setIsLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setShowUserLocation: (show: boolean) => void;
  clearError: () => void;
  getUserLocation: () => Promise<GeolocationPosition>;

  // Species selection actions
  setSelectedSpecies: (species: string | null) => void;
  syncSelectedSpecies: (species: string | null) => void;
  loadInSeason: () => Promise<void>;
  setMapStyleIndex: (index: number) => void;
  toggleNumbersLayersVisibility: () => void;
  toggleHillshade: () => void;
  setSpotsVisible: (spotsVisible: boolean) => void;
  setSpotKindVisible: (kind: SpotKind, visible: boolean) => void;
  setActiveDay: (day: number) => void;
  setMapView: (view: MapView) => void;

  // Map reference management
  setMapRef: (map: MapLibreMap | null) => void;
  updateVisibleLayers: () => void;
  restoreDarkLayersState: () => void;
}

// The theme selector picks one of these 5 whole styles — Protomaps basemap has
// no per-layer `dark` variant. All 5 carry the SAME overlay/species layers (only
// the basemap differs); AdvancedMap's [mapStyle] effect recreates the map
// (camera preserved from the store) and re-applies species visibility on swap.
// Regenerate dark/positron/darkmatter/topographic via scripts/make_carto_styles.py.
const MAP_STYLES = [
  '/funges_style.json', // 0 light (olive)
  '/funges_style_dark.json', // 1 dark
  '/funges_style_positron.json', // 2 White (Positron)
  '/funges_style_darkmatter.json', // 3 Dark Matter
  '/funges_style_topographic.json', // 4 Topographic
];
const DARK_STYLE_INDEXES = new Set([1, 3]); // drives dark UI chrome
const MAP_CENTER_KEY = 'mapCenter';
const MAP_ZOOM_KEY = 'mapZoom';
const HILLSHADE_KEY = 'hillshadeVisible';
const SPOTS_KEY = 'spotsVisible';
const SPOT_KINDS_KEY = 'spotKindsHidden';
const MAP_VIEW_KEY = 'mapView';
export const HILLSHADE_LAYER_ID = 'hillshade';
const INITIAL_CENTER: [number, number] = [7.3359, 47.7508];

// Boundaries come from the manifests via species:generate, the same numbers the
// Python scoring scripts read out of backend/generated/species_registry.json —
// so the species list and the forecast data can't disagree about where USE ends.
export function forecastRegionForCoordinate([longitude, latitude]: [
  number,
  number,
]): ForecastRegion {
  const {
    uswMaxLongitude,
    usMaxLongitude,
    seMaxLatitude,
    anzMinLongitude,
    anzMaxLatitude,
  } = GENERATED_REGION_BOUNDARIES;
  if (latitude < anzMaxLatitude && longitude > anzMinLongitude) return 'ANZ';
  if (inRussia([longitude, latitude])) return 'RU';
  if (longitude < uswMaxLongitude) return 'USW';
  if (longitude < usMaxLongitude) return 'USE';
  return latitude < seMaxLatitude ? 'SE' : 'NE';
}

const MAP_SPECIES_CODES = [
  IN_SEASON_CODE,
  ...SPECIES_DATA.filter(s => s.showOnMap).map(s => s.id),
  ...SPECTACLES.map(spectacle => spectacle.code),
];

// The species LIST follows the viewport: a US GPS fix does not make US-only species
// meaningful while the map shows Europe. The SELECTION does not. Panning a pine
// bolete into the US used to swap it for whatever the US offered first, so the
// user lost their species by moving the map. It now stays selected and the region
// simply has no layer for it; SpeciesSelector says so.
function regionalSpeciesState(
  region: ForecastRegion,
  selectedSpecies: string | null
) {
  const speciesOptions = getSpeciesOptions(region);
  return {
    forecastRegion: region,
    speciesOptions,
    selectedSpecies: isMapSpecies(selectedSpecies)
      ? selectedSpecies
      : DEFAULT_MAP_SPECIES,
  };
}

// Seeded from the RESTORED viewport (readCenter is hoisted), so a cold start in a
// saved US view opens with US species instead of the Swiss default's.
const INITIAL_REGION = forecastRegionForCoordinate(readCenter());
const INITIAL_SPECIES = regionalSpeciesState(
  INITIAL_REGION,
  localStorage.getItem('selectedSpecies')
);

export interface MapThemeOption {
  id: 'light' | 'dark' | 'white' | 'darkmatter' | 'topographic';
  styleIndex: number;
  thumbnail: string;
}

// Drives the MapThemeSelector dropdown. Names/descriptions live in
// map.json under the `themes.<id>` namespace (translated in all locales).
// Thumbnails are real screenshots, manually captured and committed to
// public/theme-thumbnails/ once each theme is visually verifiable.
export const MAP_THEMES: MapThemeOption[] = [
  { id: 'light', styleIndex: 0, thumbnail: '/theme-thumbnails/light.webp' },
  { id: 'dark', styleIndex: 1, thumbnail: '/theme-thumbnails/dark.webp' },
  { id: 'white', styleIndex: 2, thumbnail: '/theme-thumbnails/white.webp' },
  {
    id: 'darkmatter',
    styleIndex: 3,
    thumbnail: '/theme-thumbnails/darkmatter.webp',
  },
  {
    id: 'topographic',
    styleIndex: 4,
    thumbnail: '/theme-thumbnails/topographic.webp',
  },
];
function readStyleIndex(): number {
  const saved = Number(localStorage.getItem('mapStyleIndex'));
  if (Number.isInteger(saved) && saved >= 0 && saved < MAP_STYLES.length) {
    return saved;
  }
  // Back-compat with the old light/dark boolean.
  return localStorage.getItem('darkLayersVisible') === 'true' ? 1 : 0;
}

function readCenter(): [number, number] {
  try {
    const saved = JSON.parse(localStorage.getItem(MAP_CENTER_KEY) ?? 'null');
    if (
      Array.isArray(saved) &&
      saved.length === 2 &&
      saved.every(value => typeof value === 'number' && Number.isFinite(value))
    ) {
      return [saved[0], saved[1]];
    }
  } catch {
    // Ignore corrupt legacy/local values and use the default below.
  }
  return INITIAL_CENTER;
}

function readZoom(): number {
  const saved = Number(localStorage.getItem(MAP_ZOOM_KEY));
  return Number.isFinite(saved) && saved >= 2.01 && saved <= 20 ? saved : 3.5;
}

// Region overlay/forecast tilesets are heavy; keeping all four live at once (even when
// only one is in view) is what makes the map lag. We only show a region's layers when
// its activation zone intersects the viewport, so MapLibre stops loading tiles for
// off-screen regions.
//
// EU and US are each treated as ONE unit (both halves share the same combined bbox, so
// they always activate together). We CAN'T split within a continent by any bbox line:
// NE = British Isles + Nordics, SE = continental Europe, and they interleave by latitude
// (London/NE at 51.5° sits above Paris/SE at 48.8°, while Berlin/SE at 52.5° sits above
// London) — any lat/lon cut blanks half of one region's data. USE/USW overlap the same
// way across the central US. The Atlantic gap (EU ends at 45°/starts at -25°, US spans
// -125°..-66°) keeps EU and US from ever being active together. [west, south, east, north].
//
// These are NOT the forecast-region boundaries (GENERATED_REGION_BOUNDARIES above):
// tile activation is deliberately coarser and overlapping, so moving the USE/USW
// boundary does not touch this map.
export const REGION_BBOX: Record<string, [number, number, number, number]> = {
  ne: [-25, 27, 45, 72], // EU (whole): NE+SE always load together
  se: [-25, 27, 45, 72],
  use: [-125, 24, -66, 50], // US (whole): USE+USW always load together
  usw: [-125, 24, -66, 50],
  anz: [112, -48, 179, -10], // Australia and New Zealand, one region
  ru: [19, 41, 180, 82], // Russia to the antimeridian, Kaliningrad included
};

// Extract the region code (ne/se/use/usw/anz/ru) from a layer id like `mushroom_ne`
// or `walnut_se_numbers`. Returns null for non-region layers.
export function layerRegion(id: string): string | null {
  const base = id.replace(/_numbers$/, '');
  for (const r of ['usw', 'use', 'ne', 'se', 'anz', 'ru']) {
    if (base.endsWith(`_${r}`)) return r;
  }
  return null;
}

// Resolves a clicked map layer id to the uppercase RegionId used by the Data Nerd
// page/route (layerRegion produces lowercase codes; Data Nerd expects 'NE', 'ANZ', ...).
// Every mapped region has its Data page.
export function resolveDataNerdRegion(layerId: string): RegionId | null {
  return (layerRegion(layerId)?.toUpperCase() as RegionId | undefined) ?? null;
}

function regionInView(r: string, bounds: LngLatBounds): boolean {
  const box = REGION_BBOX[r];
  if (!box) return true; // unknown region: don't hide it
  const [w, s, e, n] = box;
  return (
    bounds.getEast() >= w &&
    bounds.getWest() <= e &&
    bounds.getNorth() >= s &&
    bounds.getSouth() <= n
  );
}

/** Whether the map shows the selected species' habitat instead of its forecast.
 *  Its tiles are network-only, like the relief shading. */
export const habitatShown = (
  state: Pick<MapState, 'mapView' | 'selectedSpecies' | 'forecastRegion'>
): boolean =>
  state.mapView === 'habitat' &&
  navigator.onLine &&
  hasHabitatMap(state.selectedSpecies, state.forecastRegion);

const NOTHING_YET: InSeasonList = { species: [] };

/** What is in season in the region the map is centred on. One list for the whole
 *  view: what the photos name is what every place on screen is painted by. */
export const inSeasonHere = (
  state: Pick<MapState, 'inSeason' | 'forecastRegion'>
): InSeasonList => state.inSeason?.[state.forecastRegion] ?? NOTHING_YET;

export const useMapStore = create<MapState>()(
  devtools(
    (set, get) => ({
      // Initial state
      center: readCenter(), // Switzerland until a viewport is saved
      zoom: readZoom(),
      bearing: 0,
      pitch: 0,
      mapStyle: MAP_STYLES[readStyleIndex()], // self-hosted from public/
      mapStyleIndex: readStyleIndex(),
      userLocation: null,
      userLocationError: null,
      foragingSpots: [],
      selectedSpot: null,
      selectedSpecies: INITIAL_SPECIES.selectedSpecies,
      selectedSpeciesOnMap: true,
      speciesOptions: INITIAL_SPECIES.speciesOptions,
      forecastRegion: INITIAL_REGION,
      inSeason: null,
      speciesDisplayMap: {
        // This will be programmatically generated from speciesOptions and species.json
      },
      darkLayersVisible: DARK_STYLE_INDEXES.has(readStyleIndex()),
      // ponytail: numbers layer temporarily disabled (glyph flood janks the map). The
      // toggle button + instruction entries are removed but the layers/logic stay wired;
      // re-enable by restoring the button and this localStorage read.
      numbersLayersVisible: false,
      hillshadeVisible: localStorage.getItem(HILLSHADE_KEY) !== 'false',
      spotsVisible: localStorage.getItem(SPOTS_KEY) !== 'false',
      spotKindsHidden: SPOT_KINDS.filter(kind =>
        localStorage.getItem(SPOT_KINDS_KEY)?.split(',').includes(kind)
      ),
      activeDay: 0,
      mapView:
        localStorage.getItem(MAP_VIEW_KEY) === 'habitat'
          ? 'habitat'
          : 'forecast',
      isLoading: false,
      error: null,
      showUserLocation: true,
      mapRef: null,

      // Actions
      // MapLibre's `move` event calls this on every animation frame, so the species
      // list is recomputed only when the viewport actually crosses into another
      // region — not 60 times a second.
      setCenter: center => {
        localStorage.setItem(MAP_CENTER_KEY, JSON.stringify(center));
        set(state => {
          const region = forecastRegionForCoordinate(center);
          if (region === state.forecastRegion) return { center };
          return {
            center,
            ...regionalSpeciesState(region, state.selectedSpecies),
          };
        });
      },
      setZoom: zoom => {
        localStorage.setItem(MAP_ZOOM_KEY, String(zoom));
        set({ zoom });
      },
      setBearing: bearing => set({ bearing }),
      setPitch: pitch => set({ pitch }),
      setMapStyle: mapStyle => set({ mapStyle }),
      // Deliberately does not touch the species list: GeolocateControl recenters the
      // map on the fix, and setCenter picks the region up from the viewport.
      setUserLocation: userLocation => set({ userLocation }),
      setUserLocationError: userLocationError => set({ userLocationError }),
      setForagingSpots: foragingSpots => set({ foragingSpots }),
      setSelectedSpot: selectedSpot => set({ selectedSpot }),
      setIsLoading: isLoading => set({ isLoading }),
      setError: error => set({ error }),
      setShowUserLocation: showUserLocation => set({ showUserLocation }),
      clearError: () => set({ error: null }),

      // Mirrors the URL's ?species into the store without persisting it: MapPage
      // falls back to what is in season when the query names no map species at
      // all, and that fallback is not the user's choice to remember.
      syncSelectedSpecies: selectedSpecies => set({ selectedSpecies }),

      loadInSeason: async () => {
        set({ inSeason: await fetchInSeasonLists() });
        if (get().mapRef) get().updateVisibleLayers();
      },

      // Species selection actions
      setSelectedSpecies: selectedSpecies => {
        if (selectedSpecies) {
          localStorage.setItem('selectedSpecies', selectedSpecies);
        } else {
          localStorage.removeItem('selectedSpecies');
        }
        set({ selectedSpecies });
      },

      setMapStyleIndex: (index: number) => {
        if (
          !Number.isInteger(index) ||
          index < 0 ||
          index >= MAP_STYLES.length
        ) {
          return;
        }
        localStorage.setItem('mapStyleIndex', String(index));
        // Swap the style URL; the [mapStyle] effect in AdvancedMap reloads the map.
        set({
          mapStyleIndex: index,
          mapStyle: MAP_STYLES[index],
          darkLayersVisible: DARK_STYLE_INDEXES.has(index),
        });
      },
      toggleNumbersLayersVisibility: () =>
        set(state => {
          const newState = {
            numbersLayersVisible: !state.numbersLayersVisible,
          };
          // Save to localStorage
          localStorage.setItem(
            'numbersLayersVisible',
            newState.numbersLayersVisible.toString()
          );
          // Call updateVisibleLayers after state update
          setTimeout(() => {
            const { updateVisibleLayers } = get();
            updateVisibleLayers();
          }, 0);
          return newState;
        }),
      toggleHillshade: () => {
        const next = !get().hillshadeVisible;
        localStorage.setItem(HILLSHADE_KEY, String(next));
        set({ hillshadeVisible: next });
        setTimeout(() => get().updateVisibleLayers(), 0);
      },
      setSpotsVisible: spotsVisible => {
        localStorage.setItem(SPOTS_KEY, String(spotsVisible));
        set({ spotsVisible });
      },
      setSpotKindVisible: (kind, visible) => {
        const spotKindsHidden = SPOT_KINDS.filter(other =>
          other === kind ? !visible : get().spotKindsHidden.includes(other)
        );
        localStorage.setItem(SPOT_KINDS_KEY, spotKindsHidden.join(','));
        set({ spotKindsHidden });
      },
      setActiveDay: (day: number) => {
        set({ activeDay: day });
        // Defer so state is committed before layers are re-evaluated (mirrors numbers toggle).
        setTimeout(() => get().updateVisibleLayers(), 0);
      },

      setMapView: mapView => {
        localStorage.setItem(MAP_VIEW_KEY, mapView);
        set({ mapView });
        setTimeout(() => get().updateVisibleLayers(), 0);
      },

      getUserLocation: (): Promise<GeolocationPosition> => {
        return new Promise((resolve, reject) => {
          if (!navigator.geolocation) {
            reject(new Error('Geolocation is not supported by this browser'));
            return;
          }

          navigator.geolocation.getCurrentPosition(
            position => {
              const coords: [number, number] = [
                position.coords.longitude,
                position.coords.latitude,
              ];
              set({ userLocation: coords, userLocationError: null });

              resolve(position);
            },
            error => {
              const errorMessage = `Unable to retrieve your location: ${error.message}`;
              set({ userLocationError: errorMessage });
              reject(error);
            },
            {
              enableHighAccuracy: true,
              timeout: 15000,
              maximumAge: 0,
            }
          );
        });
      },

      // Foraging spot actions
      addForagingSpot: spot =>
        set(state => ({
          foragingSpots: [...state.foragingSpots, spot],
        })),

      updateForagingSpot: (id, updates) =>
        set(state => ({
          foragingSpots: state.foragingSpots.map(spot =>
            spot.id === id ? { ...spot, ...updates } : spot
          ),
        })),

      removeForagingSpot: id =>
        set(state => ({
          foragingSpots: state.foragingSpots.filter(spot => spot.id !== id),
        })),

      // Map reference management
      setMapRef: (map: MapLibreMap | null) => set({ mapRef: map }),
      updateVisibleLayers: () => {
        const {
          mapRef,
          selectedSpecies,
          numbersLayersVisible,
          hillshadeVisible,
          activeDay,
          darkLayersVisible,
        } = get();
        const habitat = habitatShown(get());
        // Whose score the areas are painted by: the species', or the best of
        // those in season.
        const scored =
          selectedSpecies === IN_SEASON_CODE
            ? inSeasonHere(get()).species
            : selectedSpecies;

        if (!mapRef) {
          console.warn('Map reference not available.');
          return;
        }

        // getStyle() is undefined mid-swap (style not loaded yet); bail and let the
        // map's 'load' handler call this again once the new style is ready.
        const layers = mapRef.getStyle()?.layers;
        if (!layers) {
          return;
        }

        const bounds = mapRef.getBounds();
        let drawn = false;

        layers.forEach(layer => {
          const id = layer.id;

          // Relief tiles are network-only (a PMTiles archive, not part of any
          // offline package), so offline the layer is hidden outright rather
          // than rendering whatever few tiles are still in memory as patchy
          // terrain. Same source of truth as usePWA's isOnline.
          if (id.startsWith(HILLSHADE_LAYER_ID)) {
            mapRef.setLayoutProperty(
              id,
              'visibility',
              // Shaded mountains under the habitat's spikes would read as spikes.
              hillshadeVisible && navigator.onLine && !habitat
                ? 'visible'
                : 'none'
            );
            return;
          }

          // The basemap's woods, fields and towns: clutter between the spikes,
          // and half of what the habitat view costs to draw.
          if (
            layer.type === 'fill' &&
            (layer['source-layer'] === 'landuse' ||
              layer['source-layer'] === 'landcover')
          ) {
            mapRef.setLayoutProperty(
              id,
              'visibility',
              habitat ? 'none' : 'visible'
            );
            return;
          }

          if (isHabitatLayer(id)) {
            const shown =
              habitat &&
              selectedSpecies !== null &&
              habitatAreas(selectedSpecies).some(
                area =>
                  id ===
                    habitatLayerId(selectedSpecies, area, darkLayersVisible) &&
                  HABITAT_AREAS[area].regions.some(region =>
                    regionInView(region.toLowerCase(), bounds)
                  )
              );
            mapRef.setLayoutProperty(
              id,
              'visibility',
              shown ? 'visible' : 'none'
            );
            return;
          }

          // Every map species, not just the region's list: the selection can
          // come from another region, and a layer left out here keeps whatever
          // visibility and forecast day it had last.
          const isSpeciesLayer = MAP_SPECIES_CODES.some(code =>
            id.startsWith(code)
          );
          const isRelevantSpecies = selectedSpecies
            ? id.startsWith(selectedSpecies)
            : false;
          const isNumbersLayer = id.includes('numbers');
          // Off-screen regions stay hidden so their tilesets don't load (the lag fix).
          const region = layerRegion(id);
          const inView = region === null || regionInView(region, bounds);

          // One tileset now: each species has a single fill + numbers layer, both reading
          // the forecast tiles and both interpolated d0->d6 to the active day (frac 0 on
          // day 0 == today's score exactly), so there's no source swap to glitch. Numbers
          // render on every day too (interpolated), gated only by the numbers toggle.
          if (isSpeciesLayer) {
            if (
              selectedSpecies &&
              scored?.length &&
              isRelevantSpecies &&
              inView &&
              !habitat
            ) {
              const frac = activeDay / (FORECAST_DAYS - 1);
              if (isNumbersLayer) {
                if (numbersLayersVisible) {
                  mapRef.setLayoutProperty(
                    id,
                    'text-field',
                    forecastNumberField(
                      selectedSpecies,
                      frac
                    ) as ExpressionSpecification
                  );
                  // The badge colour is text-halo-color — the same score ramp as the
                  // fill — so interpolate it to the active day too, or the digit shows
                  // the forecast value on a today-coloured badge.
                  const halo = mapRef.getPaintProperty(
                    id,
                    'text-halo-color'
                  ) as unknown[];
                  if (Array.isArray(halo)) {
                    mapRef.setPaintProperty(
                      id,
                      'text-halo-color',
                      setForecastFraction(
                        halo,
                        selectedSpecies,
                        frac
                      ) as ExpressionSpecification
                    );
                  }
                  mapRef.setLayoutProperty(id, 'visibility', 'visible');
                } else {
                  mapRef.setLayoutProperty(id, 'visibility', 'none');
                }
              } else if (spectacleOfLayer(id)) {
                // Coloured by days to peak on the slider's day, not by a score.
                // Out of its season there is nothing to show: finished places
                // stay in their "done" colour until the season ends, then the
                // layer goes.
                const spectacle = spectacleOfLayer(id)!;
                if (
                  bloomInSeason(
                    new Date(),
                    spectacle,
                    (region ?? undefined) as BloomRegion | undefined
                  )
                ) {
                  mapRef.setPaintProperty(
                    id,
                    'fill-color',
                    bloomFillColor(unixDay(new Date()) + activeDay, spectacle)
                  );
                  mapRef.setLayoutProperty(id, 'visibility', 'visible');
                  drawn = true;
                } else {
                  mapRef.setLayoutProperty(id, 'visibility', 'none');
                }
              } else {
                const current = mapRef.getPaintProperty(
                  id,
                  'fill-color'
                ) as unknown[];
                if (Array.isArray(current)) {
                  mapRef.setPaintProperty(
                    id,
                    'fill-color',
                    setForecastFraction(
                      current,
                      scored,
                      frac
                    ) as ExpressionSpecification
                  );
                }
                mapRef.setPaintProperty(
                  id,
                  'fill-opacity',
                  forecastOpacity(scored, frac) as ExpressionSpecification
                );
                // See-through, the outline each piece gets below zoom 8 would
                // show twice where two meet, as a grid over the map.
                mapRef.setPaintProperty(id, 'fill-antialias', false);
                mapRef.setLayoutProperty(id, 'visibility', 'visible');
                drawn = true;
              }
            } else {
              mapRef.setLayoutProperty(id, 'visibility', 'none');
            }
          }
        });

        const onMap = drawn || habitat;
        if (get().selectedSpeciesOnMap !== onMap) {
          set({ selectedSpeciesOnMap: onMap });
        }
      },
      // ponytail: dark mode is a full style swap now; the correct style is chosen at
      // init and on toggle, so there are no per-layer ` dark` states to restore. No-op
      // kept because AdvancedMap's load handler still calls it.
      restoreDarkLayersState: () => {},
    }),
    {
      name: 'map-store',
    }
  )
);
