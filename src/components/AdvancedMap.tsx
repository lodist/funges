import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeolocateErrorEvent, GeolocatePositionEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { onStyleLost } from '@/lib/map-style-lost';
import { protocol } from '@/lib/pmtiles-protocol';
import {
  deactivateOfflineSources,
  hydrateOfflineSources,
} from '@/lib/offlineCache';
import {
  useMapStore,
  REGION_BBOX,
  resolveDataNerdRegion,
  habitatShown,
  inSeasonHere,
} from '@/store/mapStore';
import { IN_SEASON_CODE, inSeasonLayerId } from '@/lib/in-season';
import { useSelectMapSpecies } from '@/hooks/use-select-map-species';
import { useOfflineStore } from '@/store/offlineStore';
import {
  containsCoordinate,
  intersectsBounds,
  offlineMapMaxZoom,
  ONLINE_MAX_ZOOM,
  packageHasBasemap,
  packageSize,
  type OfflineContinent,
} from '@/lib/offline-packages';
import { useMap3D } from '@/hooks/use-map-3d';
import { usePWA } from '@/hooks/use-pwa';
import { hasTerrain, heightsProtocol } from '@/lib/terrain';
import {
  FORECAST_DAYS,
  FORECAST_REGIONS,
  interpolateScores,
} from '@/lib/forecast';
import { prefersReducedMotion } from '@/lib/motion';
import { isLandingPath, navHistory } from '@/lib/nav-history';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  ChefHat,
  Loader2,
  MapPin,
  Navigation,
  Info,
  WifiOff,
} from '@/lib/icons';
import { useTranslation } from 'react-i18next';

import { categoryColor } from '@/lib/categoryColor';
import {
  BAND_ACTIVE_CLASS,
  BAND_GHOST_CLASS,
  BAND_SURFACE_CLASS,
} from '@/lib/band-surface';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/store/uiStore';
import SpeciesSelector from './SpeciesSelector';
import MapThemeSelector from './MapThemeSelector';
import { useIsMobile } from '@/hooks/use-mobile';
import FeatureInfoModal from './FeatureInfoModal';
import MapFallback from './MapFallback';
import LoadingSquirrel from '@/assets/images/loading_squirrel.gif';
import { MapCredit } from '@/components/MapCredit';
import MapDock from '@/components/MapDock';
import MapSpots from '@/components/MapSpots';
import {
  bloomFillColor,
  bloomFillOpacity,
  bloomGradientCss,
  bloomLayerId,
  bloomSourceId,
  bloomInSeason,
  bloomStatus,
  bloomTilesUrl,
  spectacleByCode,
  unixDay,
} from '@/lib/bloom';
import {
  HABITAT_AREAS,
  HABITAT_MAX_ZOOM,
  HABITAT_TILE_ZOOMS,
  habitatAreas,
  habitatGradientCss,
  habitatLayerId,
  habitatResampling,
  habitatTilesUrl,
  hasHabitatMap,
  type MapView,
} from '@/lib/habitat';
import { habitatProtocol } from '@/lib/habitat-tiles';
import RouteToDishPanel, {
  type RouteSummary,
} from '@/components/RouteToDishPanel';
import { useRecipesData } from '@/data/recipes';
import {
  queryRouteDishData,
  type RouteDishPlan,
  type RouteDishResult,
} from '@/lib/route-to-dish';
import {
  fetchDrivingSummary,
  fetchWalkingRoute,
  sliceAlongPath,
} from '@/lib/route-directions';

// MapLibre v6 ships its worker as a separate ES module. Vite must bundle it
// explicitly so the worker and its shared chunk resolve in production.
maplibregl.setWorkerUrl(maplibreWorkerUrl);

// Register the pmtiles:// protocol so MapLibre can read PMTiles overlays from
// R2 (or, for a downloaded region, from the offline-cached instance already
// added to this same `protocol` singleton — see pmtiles-protocol.ts).
maplibregl.addProtocol('pmtiles', protocol.tile);
maplibregl.addProtocol('habitat', habitatProtocol);
maplibregl.addProtocol('heights', heightsProtocol);

const CONTINENT_BBOX = {
  eu: REGION_BBOX.ne,
  us: REGION_BBOX.use,
  anz: REGION_BBOX.anz,
  ru: REGION_BBOX.ru,
};
const CONTINENTS: OfflineContinent[] = ['eu', 'us', 'anz', 'ru'];

const ROUTE_SOURCE_ID = 'route-to-dish-line';
const ROUTE_LAYER_ID = 'route-to-dish-line-layer';
const ROUTE_OFF_TRAIL_SOURCE_ID = 'route-to-dish-off-trail';
const ROUTE_OFF_TRAIL_LAYER_ID = 'route-to-dish-off-trail-layer';
const MIN_SCORE_DEFAULT = 5.5;
const DEFAULT_RADIUS_KM = 30;
const ROUTE_SEGMENT_ANIMATION_MS = 750;
const ROUTE_SEGMENT_PAUSE_MS = 250;
const ROUTE_START_MARKER_DELAY_MS = 150;
const ROUTE_PANEL_REAPPEAR_DELAY_MS = 500;
const ROUTE_DISH_MOVEMENT_DEBOUNCE_MS = 500;
// Camera choreography. MapLibre already skips camera animation under
// prefers-reduced-motion (unless `essential`), so these only shape the motion
// for users who asked for it.
// Arrive: the camera starts above the user's region and zooms in to the
// saved viewport. Region scale is z5.5; a saved zoom close to that starts a
// few levels further out so there is always a visible descent.
const ARRIVE_REGION_ZOOM = 5.5;
const ARRIVE_MIN_GAP = 2.5;
const ARRIVE_DURATION_MS = 2200;
const CAMERA_EASE_MS = 900;
const ROUTE_PITCH = 45;
const ROUTE_FIT_MS = 1000;
const ROUTE_FIT_MAX_ZOOM = 13;

// Module-level, so it survives the map unmounting between routes: the fly-in
// plays on the first map of a session (PWA start, deep link) and whenever the
// map is entered from the landing page, by any link or nav item; not on a
// tab switch back from another app page.
let arrivedThisSession = false;
// Stops are read from loaded tiles, so at street zoom only the few tiles on
// screen are searched and the panel comes back empty. ~z10 puts the whole
// DEFAULT_RADIUS_KM around the start on screen on a phone.
const ROUTE_DISH_MAX_OPEN_ZOOM = 10;
const ROUTE_FIT_MARGIN_PX = 32;

function formatLatLngForUrl(coordinate: [number, number]): string {
  return `${coordinate[1]},${coordinate[0]}`;
}

function getGoogleMapsDirectionsUrl(activeRoute: ActiveRouteState): string {
  const coordinates = activeRoute.plan.orderedStops.map(
    stop => stop.coordinate
  );
  if (coordinates.length === 0) {
    return `https://www.google.com/maps/dir/?api=1&origin=${formatLatLngForUrl(activeRoute.start)}&destination=${formatLatLngForUrl(activeRoute.start)}&travelmode=walking`;
  }

  const destination = coordinates[coordinates.length - 1];
  const waypoints = coordinates.slice(0, -1);
  const params = new URLSearchParams({
    api: '1',
    origin: formatLatLngForUrl(activeRoute.start),
    destination: formatLatLngForUrl(destination),
    travelmode: 'walking',
  });

  if (waypoints.length > 0) {
    params.set(
      'waypoints',
      waypoints.map(coordinate => formatLatLngForUrl(coordinate)).join('|')
    );
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

interface MapProps {
  className?: string;
}

interface ActiveRouteState {
  plan: RouteDishPlan;
  start: [number, number];
}

/**
 * The geometry actually drawn for the active route.
 *
 * Kept separate from the plan because the plan is derived offline from forecast
 * tiles while this may come from the network: `pending` is the gap between the
 * two, and `straight` is what we fall back to when the router cannot answer.
 */
interface RoutePathState {
  status: 'pending' | 'routed' | 'straight';
  /** One coordinate array per hop: start → stop 1, stop 1 → stop 2, ... */
  legs: [number, number][][];
  /**
   * Stop → nearest path, index-aligned with the waypoints and null where the
   * router snapped close enough for the difference not to matter.
   */
  offTrail: Array<[[number, number], [number, number]] | null>;
  distanceKm: number;
  durationMinutes: number | null;
}

function buildStraightPath(
  waypoints: [number, number][],
  distanceKm: number
): RoutePathState {
  return {
    status: 'straight',
    legs: waypoints.slice(1).map((to, index) => [waypoints[index], to]),
    offTrail: [],
    distanceKm,
    durationMinutes: null,
  };
}

function closeRoutePanel(
  setIsRoutePanelOpen: React.Dispatch<React.SetStateAction<boolean>>,
  setActiveRoute: React.Dispatch<React.SetStateAction<ActiveRouteState | null>>
) {
  setIsRoutePanelOpen(false);
  setActiveRoute(null);
}

const AdvancedMap: React.FC<MapProps> = ({ className = '' }) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const routePanelRef = useRef<HTMLDivElement>(null);
  const bottomOverlayRef = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const geolocateControl = useRef<maplibregl.GeolocateControl | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  // Bumping it rebuilds the map; see onStyleLost.
  const [mapRebuilds, setMapRebuilds] = useState(0);
  const [mapError, setMapError] = useState<string | null>(null);
  const [viewportBounds, setViewportBounds] = useState<
    [number, number, number, number] | null
  >(null);
  const [selectedFeature, setSelectedFeature] =
    useState<maplibregl.GeoJSONFeature | null>(null);
  const [isFeatureModalOpen, setIsFeatureModalOpen] = useState(false);
  const [isModalFromLocateMe, setIsModalFromLocateMe] = useState(false);
  const [routeDishResult, setRouteDishResult] =
    useState<RouteDishResult | null>(null);
  const [routeDishError, setRouteDishError] = useState<string | null>(null);
  const [isRouteDishLoading, setIsRouteDishLoading] = useState(false);
  const [activeRoute, setActiveRoute] = useState<ActiveRouteState | null>(null);
  const [isRoutePanelOpen, setIsRoutePanelOpen] = useState(false);
  const [isRouteAnimating, setIsRouteAnimating] = useState(false);
  const [animatedRouteCoordinates, setAnimatedRouteCoordinates] = useState<
    [number, number][]
  >([]);
  const [routePath, setRoutePath] = useState<RoutePathState | null>(null);
  const [driveSummary, setDriveSummary] = useState<{
    distanceKm: number;
    durationMinutes: number;
  } | null>(null);
  const [showAnimatedRouteStart, setShowAnimatedRouteStart] = useState(false);
  const [visibleAnimatedStopCount, setVisibleAnimatedStopCount] = useState(0);
  const isMobile = useIsMobile();
  const recipes = useRecipesData();
  const routeInputsRef = useRef<{
    routeRecipes: Array<{
      id: string;
      title: string;
      species: string[];
    }>;
    routeStart: [number, number];
  } | null>(null);
  const routeDishDebounceTimeoutRef = useRef<number | null>(null);
  // Guards the nearby-feature probe (in the GeolocateControl setup effect
  // below) so it only runs once per trigger, not on every 'geolocate' update
  // while trackUserLocation keeps watching.
  const hasCheckedNearbyFeatures = useRef(false);
  const selectedSpeciesRef = useRef<string | null>(null);
  const arrivingRef = useRef(false);
  // The viewport the map was asked to open on. The store can lose it before
  // 'load': on phones useIsMobile flips false->true after the first render,
  // the container resizes, and MapLibre's resize fires 'move', which reports
  // the zoomed-out arrive start back into the store as if the user had moved.
  const arriveTargetRef = useRef<{
    center: [number, number];
    zoom: number;
  } | null>(null);
  // The last viewport the camera itself reported into the store. A store value
  // equal to it is an echo of the camera, not a request to move the camera.
  const cameraEchoRef = useRef<[number, number, number] | null>(null);

  const { t } = useTranslation('map');
  const { t: tRecipes } = useTranslation('recipes');
  const { setActiveModal } = useUIStore();
  const {
    center,
    zoom,
    mapStyle,
    userLocation,
    showUserLocation,
    isLoading,
    darkLayersVisible,
    numbersLayersVisible,
    setCenter,
    setZoom,
    setUserLocation,
    setIsLoading,
    setError,
    setUserLocationError,
    setShowUserLocation,
    foragingSpots,
    setMapRef,
    updateVisibleLayers,
    restoreDarkLayersState,
    selectedSpecies,
    activeDay,
    forecastRegion,
    mapView,
    setMapView,
  } = useMapStore();
  const { isOnline } = usePWA();
  const { cached: cachedPackages, activateForCoordinate } = useOfflineStore();
  const renderedBasemapKey = useRef<string | null>(isOnline ? 'online' : null);
  const cachedPackageList = useMemo(
    () => Object.values(cachedPackages),
    [cachedPackages]
  );
  // The full-screen notice means "nothing downloaded is on screen", so it has
  // to test the whole viewport. Before the first move event fires there is no
  // viewport yet; a degenerate box at the centre reduces to point containment.
  const noticeViewport: [number, number, number, number] = viewportBounds ?? [
    center[0],
    center[1],
    center[0],
    center[1],
  ];
  const hasOfflinePackageInView = cachedPackageList.some(
    item => !item.expired && intersectsBounds(item.definition, noticeViewport)
  );
  const hasOfflineBasemapAtCenter = cachedPackageList.some(
    item =>
      !item.expired &&
      packageHasBasemap(item.definition) &&
      containsCoordinate(item.definition, center[0], center[1])
  );
  const offlineBasemapAtCenter = cachedPackageList
    .filter(
      item =>
        !item.expired &&
        packageHasBasemap(item.definition) &&
        containsCoordinate(item.definition, center[0], center[1])
    )
    .sort((a, b) => packageSize(a.definition) - packageSize(b.definition))[0];
  const offlineBasemapPackageIdAtCenter = offlineBasemapAtCenter?.id;
  const offlineBasemapMaxZoom =
    offlineBasemapAtCenter?.definition.maxZoom ?? null;
  const routeStart = showUserLocation && userLocation ? userLocation : center;
  const routeRecipes = recipes.map(recipe => ({
    id: recipe.id,
    title: recipe.title,
    species: recipe.species,
  }));
  const activeRouteSummary: RouteSummary | null = routePath
    ? {
        status: routePath.status,
        distanceKm: routePath.distanceKm,
        durationMinutes: routePath.durationMinutes,
        drive: driveSummary,
      }
    : null;
  const openActiveRouteInGoogleMaps = useCallback(() => {
    if (!activeRoute) return;
    window.open(getGoogleMapsDirectionsUrl(activeRoute), '_blank');
  }, [activeRoute]);

  // The habitat view, where the species has one here (the store decides the same
  // way which layers show).
  const canShowHabitat =
    isOnline && hasHabitatMap(selectedSpecies, forecastRegion);
  const isHabitat = canShowHabitat && mapView === 'habitat';
  // A habitat is one species': from what is in season, the switch leads to that
  // of the first on the list.
  const isInSeason = selectedSpecies === IN_SEASON_CODE;
  const { species: speciesInSeason } = useMapStore(inSeasonHere);
  const habitatInSeason =
    isOnline && isInSeason
      ? speciesInSeason.find(id => hasHabitatMap(id, forecastRegion))
      : undefined;
  const selectSpecies = useSelectMapSpecies();
  const dockView: MapView | undefined = canShowHabitat
    ? mapView
    : habitatInSeason
      ? 'forecast'
      : undefined;
  const changeView = (view: MapView) => {
    if (view === 'habitat' && habitatInSeason)
      selectSpecies(habitatInSeason, { remember: false });
    setMapView(view);
  };

  // Offline, or under the cherry blossom layer or the habitat view (which hide
  // every species layer, so no species tiles load), the route planner has
  // nothing to read.
  useEffect(() => {
    if (isOnline && !isHabitat && !spectacleByCode(selectedSpecies)) return;
    closeRoutePanel(setIsRoutePanelOpen, setActiveRoute);
  }, [isOnline, isHabitat, selectedSpecies]);

  // routeStart deliberately read, not depended on: re-centering on every GPS
  // tick would fight the user panning around while the panel is open.
  useEffect(() => {
    const mapInstance = map.current;
    if (!isRoutePanelOpen || !mapLoaded || !mapInstance) return;
    if (mapInstance.getZoom() <= ROUTE_DISH_MAX_OPEN_ZOOM) return;
    mapInstance.easeTo({ center: routeStart, zoom: ROUTE_DISH_MAX_OPEN_ZOOM });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRoutePanelOpen, mapLoaded]);

  // Fit the whole route into the part of the map the overlays leave visible.
  // The panel stays mounted (only faded) while the route animates, so its box
  // is where it will sit once it reappears.
  useEffect(() => {
    const mapInstance = map.current;
    const container = mapContainer.current;
    if (!routePath || routePath.status === 'pending' || !activeRoute) return;
    if (!mapInstance || !mapLoaded || !container) return;

    const coordinates: [number, number][] = [
      activeRoute.start,
      ...routePath.legs.flat(),
      ...routePath.offTrail.flatMap(connector => connector ?? []),
    ];
    const bounds = coordinates.reduce(
      (acc, coordinate) => acc.extend(coordinate),
      new maplibregl.LngLatBounds(coordinates[0], coordinates[0])
    );

    const box = container.getBoundingClientRect();
    const panel = routePanelRef.current?.getBoundingClientRect();
    const bottom = bottomOverlayRef.current?.getBoundingClientRect();
    const padding = {
      top: ROUTE_FIT_MARGIN_PX,
      right: ROUTE_FIT_MARGIN_PX,
      bottom: ROUTE_FIT_MARGIN_PX,
      left: ROUTE_FIT_MARGIN_PX,
    };
    if (panel) {
      // A panel spanning most of the width is the phone layout: it blocks the
      // top. Otherwise it sits at the side and blocks the right.
      if (panel.width > box.width * 0.6) {
        padding.top += panel.bottom - box.top;
      } else {
        padding.right += box.right - panel.left;
      }
    }
    if (bottom) padding.bottom += Math.max(0, box.bottom - bottom.top);

    // fitBounds refuses to move at all when padding leaves no room; give the
    // route at least a sliver rather than leaving it off screen.
    const minVisible = 120;
    const overflowY = padding.top + padding.bottom + minVisible - box.height;
    if (overflowY > 0) padding.top = Math.max(0, padding.top - overflowY);
    const overflowX = padding.left + padding.right + minVisible - box.width;
    if (overflowX > 0) padding.right = Math.max(0, padding.right - overflowX);

    mapInstance.fitBounds(bounds, {
      padding,
      pitch: ROUTE_PITCH,
      maxZoom: ROUTE_FIT_MAX_ZOOM,
      duration: ROUTE_FIT_MS,
    });
  }, [routePath, activeRoute, mapLoaded]);

  useEffect(() => {
    let cancelled = false;
    const syncMapSources = async () => {
      let nextBasemapKey: string | null;
      if (isOnline) {
        await deactivateOfflineSources();
        nextBasemapKey = 'online';
      } else {
        await hydrateOfflineSources();
        nextBasemapKey = await activateForCoordinate(center[0], center[1]);
      }
      if (cancelled) return;

      // Keep the last regional archive active while crossing the Atlantic. A
      // null package has no replacement source, and reloading it would make
      // MapLibre fall back to the unreachable network URL while offline.
      if (!isOnline && nextBasemapKey === null) {
        map.current?.triggerRepaint();
        return;
      }

      // Europe and the US replace the same canonical basemap URL. Reload only
      // that vector source and the forecast's, whose downloaded files end a zoom
      // earlier, so MapLibre drops their old PMTiles headers/tile caches;
      // recreating the entire map here causes camera jumps during panning.
      if (renderedBasemapKey.current !== nextBasemapKey) {
        const reload = (id: string) => {
          const source = map.current?.getSource(id) as
            maplibregl.VectorTileSource | undefined;
          const serialized = source?.serialize();
          if (!source || !serialized || !('url' in serialized)) return false;
          if (!serialized.url) return false;
          source.setUrl(serialized.url);
          return true;
        };
        if (reload('aws')) {
          renderedBasemapKey.current = nextBasemapKey;
          FORECAST_REGIONS.forEach(region => reload(`overlay-${region}`));
          return;
        }
        if (!map.current) renderedBasemapKey.current = nextBasemapKey;
        return;
      }
      map.current?.triggerRepaint();
    };
    void syncMapSources().catch(error => {
      console.warn(
        'Unable to switch map sources for connectivity change:',
        error
      );
    });
    return () => {
      cancelled = true;
    };
    // Re-run only when movement crosses a downloaded package boundary. Ordinary
    // movement within a package must not repeatedly reopen a large local file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isOnline,
    activateForCoordinate,
    offlineBasemapPackageIdAtCenter,
    mapLoaded,
  ]);

  // The offline archive has no tiles past its package maxZoom, so MapLibre
  // renders blank instead of overzooming. Cap the camera while it is the
  // source and hand the full range back once the online tiles return. The habitat
  // view has a limit of its own.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoaded) return;
    const limit = isHabitat
      ? HABITAT_MAX_ZOOM
      : offlineMapMaxZoom(isOnline, offlineBasemapMaxZoom);
    if (instance.getMaxZoom() !== limit) instance.setMaxZoom(limit);
  }, [isOnline, isHabitat, offlineBasemapMaxZoom, mapLoaded]);

  useEffect(() => {
    routeInputsRef.current = {
      routeRecipes,
      routeStart,
    };
  }, [routeRecipes, routeStart]);

  useEffect(() => {
    selectedSpeciesRef.current = selectedSpecies;
  }, [selectedSpecies]);

  // Initialize map
  useEffect(() => {
    if (!mapContainer.current || map.current) return;

    let stopWatching: (() => void) | undefined;

    try {
      // Arrive: start above the saved (or default) viewport; the load handler
      // below zooms the camera in to it once the style is ready. The flags are
      // consumed there, not here: in dev StrictMode this effect runs twice and
      // the first map is torn down before it ever loads.
      const arriving =
        (!arrivedThisSession || isLandingPath(navHistory.previous)) &&
        !prefersReducedMotion();
      arrivingRef.current = arriving;
      arriveTargetRef.current = { center, zoom };
      map.current = new maplibregl.Map({
        container: mapContainer.current,
        style: mapStyle,
        center: center,
        zoom: arriving
          ? Math.max(3.01, Math.min(ARRIVE_REGION_ZOOM, zoom - ARRIVE_MIN_GAP))
          : zoom,
        // Basemap tiles are baked to z11 natively; MapLibre overzooms past that
        // (reuses/upscales the z11 tile) so labels/roads keep rendering using the
        // interpolation stops already authored up to z20-22 in the style files.
        maxZoom: ONLINE_MAX_ZOOM,
        minZoom: 2.01,
        collectResourceTiming: false,
        touchZoomRotate: true,
        trackResize: !isMobile, // Disable automatic resize only on mobile
        // Cap render resolution on mobile: the translucent fill layers are fill-rate
        // bound, and phones run at DPR 2-3. 1.5 cuts pixels ~2-4x with no visible loss
        // on flat-color polygons. Desktop keeps full sharpness.
        ...(isMobile
          ? { pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5) }
          : {}),
        attributionControl: false,
        localIdeographFontFamily: 'sans-serif',
      });

      // Disable rotation
      map.current.touchZoomRotate.disableRotation();

      // Navigation controls removed - zoom functionality handled by touch/scroll gestures

      // Locate-me: MapLibre's standard GeolocateControl (dot + accuracy
      // circle, live tracking). Its native corner button is hidden via CSS
      // (see globals.scss) - the app's own button drives it through
      // handleGetUserLocation -> trigger() instead. Added/removed here, in
      // step with the map instance itself (map.current.remove() below tears
      // this control down too), so there's no separate effect that could
      // try to remove it a second time after the map already has.
      const geolocate = new maplibregl.GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
        showUserLocation: true,
        showAccuracyCircle: true,
        // MapLibre's default is 15 - street level, too close to see the
        // forecast around you.
        fitBoundsOptions: { maxZoom: 11 },
      });
      geolocateControl.current = geolocate;

      geolocate.on('geolocate', (position: GeolocatePositionEvent) => {
        const coords: [number, number] = [
          position.coords.longitude,
          position.coords.latitude,
        ];
        setUserLocation(coords);
        setShowUserLocation(true);
        setIsLoading(false);

        // Only probe for nearby foraging features on the first fix after a
        // trigger - trackUserLocation keeps firing 'geolocate' as the device
        // moves, and re-opening the modal on every update would be spammy.
        if (hasCheckedNearbyFeatures.current || !map.current) return;
        hasCheckedNearbyFeatures.current = true;

        const currentMap = map.current;
        const selectedSpecies = selectedSpeciesRef.current;
        const layers =
          currentMap
            .getStyle()
            ?.layers?.map(l => l.id)
            .filter(
              id =>
                (selectedSpecies
                  ? id.startsWith(selectedSpecies)
                  : id.includes('_score')) &&
                currentMap.getLayoutProperty(id, 'visibility') === 'visible'
            ) || [];

        // Query features in the current viewport to see if any are near the user's location
        const viewportFeatures = currentMap.queryRenderedFeatures({
          layers,
        });

        // Filter features to find those close to the user's location
        const nearbyFeatures = viewportFeatures.filter(feature => {
          if (feature.geometry.type === 'Point') {
            const featureCoords = feature.geometry.coordinates as [
              number,
              number,
            ];
            const distance = Math.sqrt(
              Math.pow(featureCoords[0] - coords[0], 2) +
                Math.pow(featureCoords[1] - coords[1], 2)
            );
            // Consider features within ~1km radius (0.01 degrees is roughly 1km)
            return distance < 0.01;
          }
          return false;
        });

        if (nearbyFeatures.length > 0) {
          // Found features near user location, open modal
          setSelectedFeature(nearbyFeatures[0]);
          setIsModalFromLocateMe(true);
          setIsFeatureModalOpen(true);
        } else {
          // No features found, just log a warning
          console.warn('No foraging data available at user location:', coords);
        }
      });

      geolocate.on('trackuserlocationstart', () => {
        hasCheckedNearbyFeatures.current = false;
        setIsLoading(true);
        setError(null);
        setUserLocationError(null);
      });

      // Also fired when any camera move (a pan, the route-to-dish zoom or
      // route fit) drops the control from locked to background tracking. The
      // dot keeps updating then, so only a real switch-off may stop using the
      // user's location as the route start.
      geolocate.on('trackuserlocationend', () => {
        setIsLoading(false);
        // ponytail: private field, but the only thing telling OFF from
        // BACKGROUND here; re-check it on maplibre upgrades.
        const watchState = (geolocate as unknown as { _watchState?: string })
          ._watchState;
        if (watchState !== 'OFF') return;
        setShowUserLocation(false);
        setActiveRoute(null);
      });

      geolocate.on('error', (error: GeolocateErrorEvent) => {
        console.error('Error getting user location:', error);
        setIsLoading(false);
        setError(t('geolocation.permissionError'));
        setUserLocationError(error.message);
      });

      map.current.addControl(geolocate);

      const syncViewportBounds = () => {
        const bounds = map.current?.getBounds();
        if (!bounds) return;
        setViewportBounds([
          bounds.getWest(),
          bounds.getSouth(),
          bounds.getEast(),
          bounds.getNorth(),
        ]);
      };

      // The style draws a forecast and the relief shading by default. Opened in
      // the habitat view, the map would load both, wait for them and only then
      // hide them: hide them before the first tile is asked for.
      map.current.on('style.load', () => {
        if (!habitatShown(useMapStore.getState())) return;
        setMapRef(map.current);
        updateVisibleLayers();
      });

      // Handle map load
      map.current.on('load', () => {
        // Read the target before resize(). A deep link that landed in the
        // store while the style was loading wins; a store value that is only
        // the camera echoing its own start position does not, and the saved
        // viewport captured at creation is used instead.
        const st = useMapStore.getState();
        const echo = cameraEchoRef.current;
        const storeIsEcho =
          !!echo &&
          st.center[0] === echo[0] &&
          st.center[1] === echo[1] &&
          st.zoom === echo[2];
        const { center: targetCenter, zoom: targetZoom } =
          storeIsEcho && arriveTargetRef.current
            ? arriveTargetRef.current
            : { center: st.center, zoom: st.zoom };
        setMapLoaded(true);
        // 'move' does not fire during initialization, so seed the viewport here
        // or the offline notice falls back to point containment until first pan.
        syncViewportBounds();
        setMapError(null);
        setMapRef(map.current);
        updateVisibleLayers();
        restoreDarkLayersState();

        // Set optimal dimensions based on calculated screen dimensions
        if (map.current) {
          // Force initial resize with correct dimensions
          map.current.resize();
        }

        // resize() fires 'move', which reports the camera back into the store
        // and used to overwrite that deep link. Ease to the target instead;
        // on the first map of the session this is also the arrive animation.
        if (map.current) {
          const cam = map.current.getCenter();
          const offTarget =
            cam.lng !== targetCenter[0] ||
            cam.lat !== targetCenter[1] ||
            map.current.getZoom() !== targetZoom;
          if (offTarget) {
            map.current.easeTo({
              center: targetCenter,
              zoom: targetZoom,
              duration: arrivingRef.current ? ARRIVE_DURATION_MS : 0,
            });
          }
          arrivingRef.current = false;
          arrivedThisSession = true;
        }

        // A style switch tears down and recreates the whole map (and, with
        // it, the GeolocateControl above) - if the user had their location
        // active, the new control starts back at OFF and won't show the dot
        // on its own. Re-trigger it here so tracking resumes automatically
        // instead of the indicator silently vanishing while the button
        // still shows "active". Checking userLocation too (not just the
        // showUserLocation flag, which defaults to true from first mount)
        // so this never fires as an unsolicited geolocation prompt before
        // the user has ever pressed the button themselves.
        if (showUserLocation && userLocation) {
          geolocate.trigger();
        }
      });

      // The 'error' event fires for RECOVERABLE problems: a single tile failing, a
      // transient cache/service-worker hiccup on a range request (ERR_CACHE_OPERATION_
      // _NOT_SUPPORTED), a not-yet-built forecast tileset, etc. None of these should
      // ever blank the working map — log and carry on. Genuine "cannot create the map"
      // failures (e.g. WebGL unsupported) throw from the constructor and are handled by
      // the try/catch below, which is the only path that shows the fallback screen.
      map.current.on('error', e => {
        const sourceId = (e as unknown as { sourceId?: string }).sourceId;
        console.warn('MapLibre error (non-fatal):', sourceId ?? '', e);
      });

      stopWatching = onStyleLost(map.current, () => setMapRebuilds(n => n + 1));

      // Handle map move
      map.current.on('move', () => {
        if (map.current) {
          const center = map.current.getCenter();
          const currentZoom = map.current.getZoom();
          cameraEchoRef.current = [center.lng, center.lat, currentZoom];
          setCenter([center.lng, center.lat]);
          setZoom(currentZoom);
          syncViewportBounds();
        }
      });

      // Re-evaluate which region tilesets are in view once movement settles, so
      // off-screen regions stop loading tiles (keeps only the visible region live).
      map.current.on('moveend', () => {
        updateVisibleLayers();
      });
    } catch (error) {
      console.error('Error initializing map:', error);
      setMapError(t('error.initFailed'));
    }

    return () => {
      stopWatching?.();
      if (map.current) {
        // map.remove() already tears down every registered control
        // (including geolocate.onRemove()) - don't call removeControl()
        // separately, it would run onRemove() a second time on an already
        // torn-down control and throw.
        map.current.remove();
        map.current = null;
      }
      geolocateControl.current = null;
      // The new map instance starts unloaded. Resetting this makes mapLoaded go
      // false->true when the new map fires 'load', which re-runs every
      // [mapLoaded]-gated effect (route source/layer, offline sources, markers)
      // against the NEW instance. Without this, a style swap leaves mapLoaded
      // stuck true, those effects never re-run, and e.g. the route line is never
      // re-added to the new map — drawing a route shows markers but no line.
      setMapLoaded(false);
      setMapRef(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapStyle, mapRebuilds]);

  // Update map when center or zoom changes
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoaded) return;

    const echo = cameraEchoRef.current;
    if (
      echo &&
      echo[0] === center[0] &&
      echo[1] === center[1] &&
      echo[2] === zoom
    )
      return;
    const current = instance.getCenter();
    if (
      current.lng === center[0] &&
      current.lat === center[1] &&
      instance.getZoom() === zoom
    )
      return;

    // Anything else came from outside the map (a deep link, the offline page,
    // the first load's arrive): ease there instead of teleporting. MapLibre
    // drops the animation itself under reduced motion.
    instance.easeTo({
      center,
      zoom,
      duration: arrivingRef.current ? ARRIVE_DURATION_MS : CAMERA_EASE_MS,
    });
    arrivingRef.current = false;
  }, [center, zoom, mapLoaded]);

  // Update visible layers when species or layer visibility changes
  useEffect(() => {
    if (mapLoaded) {
      updateVisibleLayers();
    }
  }, [mapLoaded, updateVisibleLayers]);

  // Update visible layers when species selection changes
  useEffect(() => {
    if (mapLoaded) {
      updateVisibleLayers();
    }
  }, [mapLoaded, updateVisibleLayers, selectedSpecies]);

  // Update visible layers when layer visibility toggles change, or when the
  // connection comes and goes (the relief layer is online-only).
  useEffect(() => {
    if (mapLoaded) {
      updateVisibleLayers();
    }
  }, [
    mapLoaded,
    updateVisibleLayers,
    darkLayersVisible,
    numbersLayersVisible,
    isOnline,
  ]);

  useEffect(() => {
    if (!map.current || !mapLoaded) return;
    if (!isRoutePanelOpen) return;

    const mapInstance = map.current;

    const clearScheduledCompute = () => {
      if (routeDishDebounceTimeoutRef.current !== null) {
        window.clearTimeout(routeDishDebounceTimeoutRef.current);
        routeDishDebounceTimeoutRef.current = null;
      }
    };

    const computeRoutes = () => {
      clearScheduledCompute();

      const routeInputs = routeInputsRef.current;
      if (!routeInputs) return;

      setIsRouteDishLoading(true);
      setRouteDishError(null);

      try {
        const nextResult = queryRouteDishData({
          map: mapInstance,
          recipes: routeInputs.routeRecipes,
          start: routeInputs.routeStart,
          minScore: MIN_SCORE_DEFAULT,
          radiusKm: DEFAULT_RADIUS_KM,
          frac: activeDay > 0 ? activeDay / (FORECAST_DAYS - 1) : 0,
        });

        setRouteDishResult(nextResult);
      } catch (caughtError) {
        setRouteDishError(
          caughtError instanceof Error
            ? caughtError.message
            : 'Unable to compute nearby recipe routes'
        );
      } finally {
        setIsRouteDishLoading(false);
      }
    };

    const scheduleRoutesComputation = () => {
      clearScheduledCompute();
      setIsRouteDishLoading(true);
      routeDishDebounceTimeoutRef.current = window.setTimeout(() => {
        computeRoutes();
      }, ROUTE_DISH_MOVEMENT_DEBOUNCE_MS);
    };

    if (mapInstance.isMoving()) {
      scheduleRoutesComputation();
    } else {
      computeRoutes();
    }

    mapInstance.on('move', scheduleRoutesComputation);

    return () => {
      clearScheduledCompute();
      mapInstance.off('move', scheduleRoutesComputation);
    };
  }, [isRoutePanelOpen, mapLoaded, routeStart, tRecipes, activeDay]);

  useEffect(() => {
    if (!map.current || !mapLoaded) return;

    const emptyRoute: GeoJSON.FeatureCollection<GeoJSON.Geometry> = {
      type: 'FeatureCollection',
      features: [],
    };
    const existingSource = map.current.getSource(ROUTE_SOURCE_ID) as
      maplibregl.GeoJSONSource | undefined;

    if (!existingSource) {
      map.current.addSource(ROUTE_SOURCE_ID, {
        type: 'geojson',
        data: emptyRoute,
      });
    }

    if (!map.current.getLayer(ROUTE_LAYER_ID)) {
      map.current.addLayer({
        id: ROUTE_LAYER_ID,
        type: 'line',
        source: ROUTE_SOURCE_ID,
        paint: {
          'line-color': '#800020',
          'line-width': 4,
          'line-opacity': 0.9,
        },
      });
    }

    if (!map.current.getSource(ROUTE_OFF_TRAIL_SOURCE_ID)) {
      map.current.addSource(ROUTE_OFF_TRAIL_SOURCE_ID, {
        type: 'geojson',
        data: emptyRoute,
      });
    }

    // Dashed, because these stubs are the honest part of the route: a foraging
    // stop is a forecast cell, not an address, and the last stretch to one
    // often has no path at all. Drawing it solid would claim a way exists.
    if (!map.current.getLayer(ROUTE_OFF_TRAIL_LAYER_ID)) {
      map.current.addLayer({
        id: ROUTE_OFF_TRAIL_LAYER_ID,
        type: 'line',
        source: ROUTE_OFF_TRAIL_SOURCE_ID,
        paint: {
          'line-color': '#800020',
          'line-width': 3,
          'line-opacity': 0.7,
          'line-dasharray': [1, 1.5],
        },
      });
    }
  }, [mapLoaded]);

  useEffect(() => {
    if (!map.current || !mapLoaded) return;

    const source = map.current.getSource(ROUTE_SOURCE_ID) as
      maplibregl.GeoJSONSource | undefined;
    if (!source) return;

    source.setData({
      type: 'FeatureCollection',
      features:
        animatedRouteCoordinates.length >= 2
          ? [
              {
                type: 'Feature',
                geometry: {
                  type: 'LineString',
                  coordinates: animatedRouteCoordinates,
                },
                properties: {},
              },
            ]
          : [],
    });
  }, [animatedRouteCoordinates, mapLoaded]);

  useEffect(() => {
    if (!map.current || !mapLoaded) return;

    const source = map.current.getSource(ROUTE_OFF_TRAIL_SOURCE_ID) as
      maplibregl.GeoJSONSource | undefined;
    if (!source) return;

    // Index-aligned with the waypoints, so slicing by the stop reveal count
    // keeps a connector from appearing before the stop it belongs to.
    const visibleOffTrail = showAnimatedRouteStart
      ? (routePath?.offTrail ?? [])
          .slice(0, visibleAnimatedStopCount + 1)
          .flatMap(connector => (connector ? [connector] : []))
      : [];

    source.setData({
      type: 'FeatureCollection',
      features: visibleOffTrail.map(connector => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: connector },
        properties: {},
      })),
    });
  }, [routePath, mapLoaded, showAnimatedRouteStart, visibleAnimatedStopCount]);

  // Ask the router for real walking geometry before anything is drawn, so the
  // line animates once along the paths instead of snapping from straight to
  // routed halfway through.
  useEffect(() => {
    if (!activeRoute) {
      setRoutePath(null);
      setDriveSummary(null);
      return;
    }

    const waypoints: [number, number][] = [
      activeRoute.start,
      ...activeRoute.plan.orderedStops.map(stop => stop.coordinate),
    ];
    const straightPath = buildStraightPath(
      waypoints,
      activeRoute.plan.estimatedDistanceKm
    );

    if (waypoints.length < 2) {
      setRoutePath(straightPath);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    setRoutePath({ ...straightPath, status: 'pending' });

    // fetchWalkingRoute resolves to null rather than rejecting, so every
    // failure mode lands on the same straight-line fallback.
    fetchWalkingRoute(waypoints, controller.signal).then(route => {
      if (cancelled) return;

      if (!route) {
        setRoutePath(straightPath);
        return;
      }

      setRoutePath({
        status: 'routed',
        legs: route.legs.map(leg => leg.coordinates),
        offTrail: route.offTrail,
        distanceKm: route.distanceMeters / 1000,
        durationMinutes: Math.round(route.durationSeconds / 60),
      });
    });

    // Deliberately not awaited alongside the walking route: the drive figure is
    // a number in the panel, and holding the line's animation for a second
    // request would make the map feel slower to buy nothing.
    setDriveSummary(null);
    fetchDrivingSummary(waypoints, controller.signal).then(drive => {
      if (cancelled || !drive) return;
      setDriveSummary({
        distanceKm: drive.distanceMeters / 1000,
        durationMinutes: Math.round(drive.durationSeconds / 60),
      });
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeRoute]);

  useEffect(() => {
    if (!routePath || routePath.status === 'pending') {
      // Not `true` while pending: the panel is hidden during the animation, and
      // hiding it for a network round trip too would look like a stall.
      setIsRouteAnimating(false);
      setAnimatedRouteCoordinates([]);
      setShowAnimatedRouteStart(false);
      setVisibleAnimatedStopCount(0);
      return;
    }

    const legs = routePath.legs;

    let cancelled = false;
    let frameId: number | null = null;
    const timeoutIds: number[] = [];

    const cleanupAnimation = () => {
      cancelled = true;
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
      timeoutIds.forEach(timeoutId => window.clearTimeout(timeoutId));
    };

    const animateLeg = (legIndex: number) => {
      if (cancelled) return;

      if (legIndex >= legs.length) {
        timeoutIds.push(
          window.setTimeout(() => {
            if (!cancelled) {
              setIsRouteAnimating(false);
            }
          }, ROUTE_PANEL_REAPPEAR_DELAY_MS)
        );
        return;
      }

      const leg = legs[legIndex];
      const completedCoordinates = legs.slice(0, legIndex).flat();
      let startedAt: number | null = null;

      const step = (timestamp: number) => {
        if (cancelled) return;

        if (startedAt === null) {
          startedAt = timestamp;
        }

        const progress = Math.min(
          (timestamp - startedAt) / ROUTE_SEGMENT_ANIMATION_MS,
          1
        );

        // Sliced by length, not by vertex: a routed leg bunches vertices at
        // junctions, and one vertex per frame would crawl through them.
        setAnimatedRouteCoordinates([
          ...completedCoordinates,
          ...sliceAlongPath(leg, progress),
        ]);

        if (progress < 1) {
          frameId = window.requestAnimationFrame(step);
          return;
        }

        setAnimatedRouteCoordinates(legs.slice(0, legIndex + 1).flat());
        setVisibleAnimatedStopCount(legIndex + 1);

        timeoutIds.push(
          window.setTimeout(() => {
            animateLeg(legIndex + 1);
          }, ROUTE_SEGMENT_PAUSE_MS)
        );
      };

      frameId = window.requestAnimationFrame(step);
    };

    setAnimatedRouteCoordinates([]);
    setShowAnimatedRouteStart(false);
    setVisibleAnimatedStopCount(0);
    setIsRouteAnimating(true);

    timeoutIds.push(
      window.setTimeout(() => {
        if (cancelled) return;

        setShowAnimatedRouteStart(true);
        if (legs.length > 0) {
          setAnimatedRouteCoordinates([legs[0][0]]);
        }
        animateLeg(0);
      }, ROUTE_START_MARKER_DELAY_MS)
    );

    return cleanupAnimation;
  }, [routePath]);

  // Sit back flat once the route clears; the tilted fit itself happens where
  // the walking geometry arrives, so it frames the real path.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoaded || activeRoute) return;
    if (instance.getPitch() !== 0) {
      instance.easeTo({ pitch: 0, duration: CAMERA_EASE_MS });
    }
  }, [activeRoute, mapLoaded]);

  useEffect(() => {
    if (!map.current || !mapLoaded) return;

    const routeMarkers: maplibregl.Marker[] = [];

    if (activeRoute && showAnimatedRouteStart) {
      const startElement = document.createElement('div');
      startElement.className = 'route-to-dish-start-marker';
      startElement.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:9999px;background:#800020;color:#fff7e6;border:3px solid #e8d7a5;box-shadow:0 4px 10px rgba(128,0,32,0.28);">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 11l18-8-8 18-2-8-8-2z"></path>
          </svg>
        </div>
      `;

      routeMarkers.push(
        new maplibregl.Marker({ element: startElement })
          .setLngLat(activeRoute.start)
          .addTo(map.current)
      );

      activeRoute.plan.orderedStops
        .slice(0, visibleAnimatedStopCount)
        .forEach((stop, index) => {
          const markerElement = document.createElement('div');
          markerElement.className = 'route-to-dish-stop-marker';
          markerElement.innerHTML = `
            <div style="display:flex;flex-direction:column;align-items:center;transform:translateY(-6px);">
              <div style="display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9999px;background:#b38a3c;color:#fff9eb;font-weight:700;border:3px solid #800020;box-shadow:0 4px 10px rgba(128,0,32,0.18);">${index + 1}</div>
            </div>
          `;

          routeMarkers.push(
            new maplibregl.Marker({ element: markerElement })
              .setLngLat(stop.coordinate)
              .addTo(map.current!)
          );
        });
    }

    return () => {
      routeMarkers.forEach(marker => marker.remove());
    };
  }, [
    activeRoute,
    mapLoaded,
    showAnimatedRouteStart,
    visibleAnimatedStopCount,
  ]);

  // The spectacles (lib/bloom.ts): cherry blossom, ... Their tiles are added the
  // first time one is picked, not with the style: the style's overlay block is
  // species scores only, and species:check and the style tests hold it to that.
  // The rest works as for a species: the slider, the legend (with the
  // spectacle's own scale) and the info modal.
  const spectacle = spectacleByCode(selectedSpecies);
  const isBloom = spectacle !== undefined;
  const dockProps = isHabitat
    ? {
        gradient: habitatGradientCss(darkLayersVisible),
        low: t('habitat.low'),
        label: t('view.habitat'),
        high: t('habitat.high'),
      }
    : spectacle
      ? {
          gradient: bloomGradientCss(spectacle),
          low: t('bloom.later'),
          label: t([`${spectacle.keys}.legend`, 'bloom.legend']),
          high: t('bloom.past'),
        }
      : {};

  useEffect(() => {
    const instance = map.current;
    // Off-season there is nothing to fetch: no tiles yet, or last season's.
    if (
      !instance ||
      !mapLoaded ||
      !spectacle ||
      !bloomInSeason(new Date(), spectacle)
    )
      return;
    const layers = instance.getStyle()?.layers ?? [];
    // The species fills' opacity, over the basemap's land and towns but under
    // its sea and lakes: their coastline is finer than the cells' ground, so the
    // water hides any of it past the shore. Roads and labels stay on top.
    const beforeId =
      layers.find(
        layer =>
          layer.type === 'fill' &&
          'source-layer' in layer &&
          layer['source-layer'] === 'water'
      )?.id ??
      layers.find(
        layer =>
          'source' in layer &&
          typeof layer.source === 'string' &&
          layer.source.startsWith('overlay')
      )?.id;
    for (const region of spectacle.regions) {
      // Only where it is in season: south of the equator its months differ.
      if (!bloomInSeason(new Date(), spectacle, region)) continue;
      if (!instance.getSource(bloomSourceId(region, spectacle))) {
        instance.addSource(bloomSourceId(region, spectacle), {
          type: 'vector',
          url: bloomTilesUrl(region, spectacle),
        });
      }
      if (!instance.getLayer(bloomLayerId(region, spectacle))) {
        instance.addLayer(
          {
            id: bloomLayerId(region, spectacle),
            type: 'fill',
            source: bloomSourceId(region, spectacle),
            'source-layer': `${region}_${spectacle.tiles}`,
            layout: { visibility: 'none' },
            paint: {
              'fill-color': bloomFillColor(unixDay(new Date()), spectacle),
              'fill-opacity': bloomFillOpacity(spectacle),
              // Off at every zoom: the cells share their edges, and an
              // antialiased edge draws them as a faint grid.
              'fill-antialias': false,
            },
          },
          beforeId
        );
      }
    }
    updateVisibleLayers();
  }, [mapLoaded, spectacle, updateVisibleLayers]);

  // What is in season: one more layer over each region's forecast, a copy of a
  // species' own that the store then paints by the best of the list. Not in the
  // style files, like the spectacles': those hold one layer per species.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoaded || !isInSeason) return;
    // See the habitat's tiles below: not before the new theme's style is in.
    if (useMapStore.getState().mapRef !== instance) return;
    const layers = instance.getStyle()?.layers ?? [];
    for (const region of FORECAST_REGIONS) {
      const id = inSeasonLayerId(region);
      const model = layers.find(layer => layer.id === `boletus_${region}`);
      if (!model || instance.getLayer(id)) continue;
      instance.addLayer(
        { ...model, id, layout: { visibility: 'none' } } as typeof model,
        model.id
      );
    }
    updateVisibleLayers();
  }, [mapLoaded, isInSeason, updateVisibleLayers]);

  // The habitat view's tiles, added like the spectacles' the first time they are
  // asked for. Over the roads, which would run across the spikes as threads, and
  // under the labels.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoaded || !isHabitat || !selectedSpecies) return;
    // A change between light and dark lands here with the new map before its
    // style is in, mapLoaded still true from the old one: the store holds a map
    // only once its style is there, and mapLoaded runs this again then.
    if (useMapStore.getState().mapRef !== instance) return;
    for (const area of habitatAreas(selectedSpecies)) {
      const id = habitatLayerId(selectedSpecies, area, darkLayersVisible);
      if (!instance.getSource(id)) {
        instance.addSource(id, {
          type: 'raster',
          tiles: [habitatTilesUrl(selectedSpecies, area, darkLayersVisible)],
          ...HABITAT_TILE_ZOOMS,
          bounds: HABITAT_AREAS[area].bounds,
          // The tiles are 512 px: drawn at 256 they are sharp on a dense screen,
          // and a plain one needs only a quarter of them.
          tileSize: instance.getPixelRatio() > 1 ? 256 : 512,
          attribution: HABITAT_AREAS[area].attribution,
        });
      }
      if (instance.getLayer(id)) continue;
      const layers = instance.getStyle()?.layers ?? [];
      const lastOverlay = layers.reduce(
        (last, layer, index) =>
          'source' in layer &&
          typeof layer.source === 'string' &&
          layer.source.startsWith('overlay')
            ? index
            : last,
        -1
      );
      instance.addLayer(
        {
          id,
          type: 'raster',
          source: id,
          layout: { visibility: 'none' },
          paint: {
            'raster-resampling': habitatResampling(instance.getPixelRatio()),
          },
        },
        layers.find(
          (layer, index) => index > lastOverlay && layer.type === 'symbol'
        )?.id
      );
    }
    updateVisibleLayers();
  }, [
    mapLoaded,
    isHabitat,
    selectedSpecies,
    darkLayersVisible,
    updateVisibleLayers,
  ]);

  // Show feature info on click
  useEffect(() => {
    if (!map.current || !mapLoaded) return;
    const handleClick = (e: maplibregl.MapMouseEvent) => {
      // One fill layer per species is visible for the selected species on every day;
      // its feature carries the endpoints we interpolate below for forecast days.
      const layers =
        map.current
          ?.getStyle()
          ?.layers?.map(l => l.id)
          .filter(
            id =>
              selectedSpecies &&
              id.startsWith(selectedSpecies) &&
              map.current?.getLayoutProperty(id, 'visibility') === 'visible'
          ) || [];
      const isBloomClick = spectacleByCode(selectedSpecies) !== undefined;
      // Towns and woods are a few pixels wide at country zoom, so a spectacle
      // tap counts within 5 px.
      const { x, y } = e.point;
      const features = map.current?.queryRenderedFeatures(
        isBloomClick
          ? [
              [x - 5, y - 5],
              [x + 5, y + 5],
            ]
          : e.point,
        { layers }
      );
      // A cherry blossom cell carries a peak date. Only last season's file,
      // waiting for 1 February's run, has nothing to list; where two regions
      // overlap, the other one may already hold this season's.
      const f = isBloomClick
        ? features?.find(
            candidate =>
              bloomStatus(
                Number(candidate.properties?.peak),
                unixDay(new Date()) + activeDay
              ) !== 'stale'
          )
        : features?.[0];
      if (f) {
        // Each feature carries both endpoints (`_score` = d0/today, `_score_d6` = day 6).
        // Always fold them to the active day's value (frac 0 on day 0 == today exactly) so
        // the modal shows day-appropriate scores and never the raw `_score_d6` keys.
        const feature = {
          ...f,
          // A getter on MapGeoJSONFeature, which the spread drops. A cherry
          // blossom feature is every town with that peak day, so its place is
          // the tap, not the biggest of those towns.
          geometry: isBloomClick
            ? {
                type: 'Point' as const,
                coordinates: [e.lngLat.lng, e.lngLat.lat],
              }
            : f.geometry,
          properties: interpolateScores(
            f.properties || {},
            activeDay / (FORECAST_DAYS - 1)
          ),
        } as typeof f;
        setSelectedFeature(feature);
        setIsModalFromLocateMe(false);
        setIsFeatureModalOpen(true);
      }
    };
    map.current.on('click', handleClick);
    return () => {
      map.current?.off('click', handleClick);
    };
  }, [mapLoaded, selectedSpecies, activeDay]);

  // Locate-me button: delegates to the standard MapLibre GeolocateControl
  // (set up in the "Initialize map" effect above) instead of a hand-rolled
  // geolocation flow. trigger() mirrors clicking the control's own button —
  // its internal state machine handles starting tracking when off and
  // stopping it when active, so no on/off branching is needed here.
  const handleGetUserLocation = () => {
    geolocateControl.current?.trigger();
  };

  // Add foraging spot markers
  useEffect(() => {
    if (!map.current || !mapLoaded || !foragingSpots.length) return;

    // Remove existing foraging spot markers
    const existingMarkers = document.querySelectorAll('.foraging-spot-marker');
    existingMarkers.forEach(marker => marker.remove());

    // Create markers for each foraging spot
    const markers: maplibregl.Marker[] = [];

    foragingSpots.forEach(spot => {
      // Was a red / emerald / violet / amber quartet - a four-hue semantic
      // palette the system rejects, and a second contradictory colouring
      // of the same categories the data page already coloured differently.
      // maplibre writes this into an SVG fill attribute, so it needs the
      // resolved value rather than a var().
      const markerColor = categoryColor(spot.type);

      const marker = new maplibregl.Marker({
        color: markerColor,
        className: 'foraging-spot-marker',
      })
        .setLngLat(spot.coordinates)
        .addTo(map.current!);

      // Add popup with spot information
      const popup = new maplibregl.Popup({ offset: 25 }).setHTML(`
        <div class="p-3 max-w-xs">
          <h3 class="font-semibold text-lg mb-2">${spot.name}</h3>
          <p class="text-sm text-muted-foreground mb-2">${spot.description}</p>
          <div class="flex items-center gap-2 mb-2">
            <span class="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${
              spot.type === 'mushroom'
                ? 'bg-destructive/10 text-destructive-text'
                : spot.type === 'berry'
                  ? 'bg-secondary text-primary-text'
                  : spot.type === 'herb'
                    ? 'bg-muted text-primary-text'
                    : 'bg-status-warning-background text-status-warning-text'
            }">
              ${spot.type}
            </span>
            <span class="text-xs text-muted-foreground">
              Confidence: ${(spot.confidence * 100).toFixed(0)}%
            </span>
          </div>
          <div class="text-xs text-muted-foreground">
            <p>Season: ${spot.season.join(', ')}</p>
            <p>Last updated: ${new Date(spot.lastUpdated).toLocaleDateString()}</p>
          </div>
        </div>
      `);

      marker.setPopup(popup);
      markers.push(marker);
    });

    return () => {
      markers.forEach(marker => marker.remove());
    };
  }, [foragingSpots, mapLoaded]);

  // Offline fallback: the real basemap tiles are NetworkOnly (PMTiles range
  // requests can't be cached), so when offline, show a static snapshot behind
  // the (locally-cached) overlay/forecast vector layers for any downloaded
  // continent. Georeferenced as an `image` source, so it pans/zooms with the
  // map like any other layer within its own bbox.
  useEffect(() => {
    if (!map.current || !mapLoaded) return;
    const mapInstance = map.current;
    const firstLayerId = mapInstance.getStyle()?.layers?.[0]?.id;

    CONTINENTS.forEach(continent => {
      const sourceId = `offline-basemap-${continent}`;
      const layerId = `${sourceId}-layer`;
      const hasContinentPackage = cachedPackageList.some(
        item => !item.expired && item.definition.continent === continent
      );
      const shouldShow =
        !isOnline && !hasOfflineBasemapAtCenter && hasContinentPackage;
      const exists = Boolean(mapInstance.getSource(sourceId));

      if (shouldShow && !exists) {
        const [west, south, east, north] = CONTINENT_BBOX[continent];
        mapInstance.addSource(sourceId, {
          type: 'image',
          url: `${import.meta.env.BASE_URL}offline-snapshots/${continent}.png`,
          coordinates: [
            [west, north],
            [east, north],
            [east, south],
            [west, south],
          ],
        });
        mapInstance.addLayer(
          { id: layerId, type: 'raster', source: sourceId },
          firstLayerId
        );
      } else if (!shouldShow && exists) {
        if (mapInstance.getLayer(layerId)) mapInstance.removeLayer(layerId);
        mapInstance.removeSource(sourceId);
      }
    });
  }, [mapLoaded, isOnline, cachedPackageList, hasOfflineBasemapAtCenter]);

  const canShow3D = isOnline && !isHabitat && !activeRoute;
  const { is3D, toggle: toggle3D } = useMap3D(map, mapLoaded, canShow3D);

  if (mapError) {
    return (
      <MapFallback error={mapError} onRetry={() => window.location.reload()} />
    );
  }

  const selectedFeatureLayerId = (
    selectedFeature as maplibregl.MapGeoJSONFeature | null
  )?.layer?.id;
  const dataNerdRegion = selectedFeatureLayerId
    ? resolveDataNerdRegion(selectedFeatureLayerId)
    : null;

  return (
    <>
      {/* Main container - Fixed dimensions only on mobile for better performance */}
      <div
        className={`relative ${isMobile ? 'h-full' : 'h-[calc(100vh-1rem)] my-2 pr-2'} ${className}`}
        style={
          isMobile
            ? {
                width: window.innerWidth,
                height: window.innerHeight,
                margin: 0,
                padding: 0,
              }
            : undefined
        }
      >
        {/* Map container - Fixed dimensions only on mobile for better performance */}
        <div
          ref={mapContainer}
          className={`${isMobile ? '' : 'rounded-lg overflow-hidden'} ${!isMobile ? 'w-full h-full' : 'overflow-hidden'}`}
          style={
            isMobile
              ? {
                  width: window.innerWidth,
                  height: window.innerHeight,
                }
              : undefined
          }
        />

        {/* Loading overlay */}
        {!mapLoaded && (
          <div className='absolute inset-0 bg-background/80 flex items-center justify-center'>
            <div className='flex flex-col items-center gap-2'>
              <img
                src={LoadingSquirrel}
                alt='Loading...'
                className='h-[13.4rem] w-[13.4rem]'
              />
            </div>
          </div>
        )}

        {/* Offline notice. The map still initializes offline — the style JSON is
            precached — so it renders as empty background with no error and
            nothing tells the user why. mapError never fires for this.
            Hide it as soon as any downloaded package overlaps the viewport. */}
        {!isOnline && !hasOfflinePackageInView && (
          <div className='absolute inset-0 z-30 flex items-center justify-center p-6 pointer-events-none'>
            <div className='max-w-xs rounded-lg border bg-background/95 p-4 text-center shadow-lg'>
              <WifiOff className='mx-auto mb-2 h-6 w-6 text-muted-foreground' />
              <h3 className='mb-1 text-sm font-semibold'>
                {t('offline.title')}
              </h3>
              <p className='text-xs text-muted-foreground'>
                {t('offline.noPackageMessage')}
              </p>
            </div>
          </div>
        )}

        {/* Species selector - top left corner */}
        <div className='absolute top-2 left-2 z-20'>
          <SpeciesSelector className='w-auto' />
        </div>

        {/* Control buttons */}
        {/* One rail, not five loose circles: the tools read as a set. */}
        <div
          className={cn(
            'absolute top-2 right-4 z-20 flex flex-col gap-1 rounded-full p-1 elevation-raised',
            BAND_SURFACE_CLASS
          )}
        >
          {/* User location button */}
          <Button
            variant='ghost'
            size='icon'
            onClick={handleGetUserLocation}
            disabled={isLoading}
            className={
              showUserLocation && userLocation
                ? BAND_ACTIVE_CLASS
                : BAND_GHOST_CLASS
            }
            title={t('getLocation')}
          >
            {isLoading ? (
              <Loader2 className='h-4 w-4 animate-spin' />
            ) : (
              <Navigation className='h-4 w-4' />
            )}
          </Button>

          <MapSpots />

          {/* Map theme selector (Light/Dark/White/Dark Matter/Topographic) */}
          <MapThemeSelector isOnline={isOnline} onBand />

          {isOnline && !isBloom && !isHabitat && (
            <Button
              variant='ghost'
              size='icon'
              onClick={() => {
                if (isRoutePanelOpen) {
                  closeRoutePanel(setIsRoutePanelOpen, setActiveRoute);
                  return;
                }

                setIsRoutePanelOpen(true);
              }}
              className={
                isRoutePanelOpen ? BAND_ACTIVE_CLASS : BAND_GHOST_CLASS
              }
              title={tRecipes('routePanel.title')}
              aria-label={tRecipes('routePanel.title')}
            >
              <ChefHat className='h-4 w-4' />
            </Button>
          )}

          {/* Info button */}
          <Button
            variant='ghost'
            size='icon'
            className={BAND_GHOST_CLASS}
            onClick={() => setActiveModal('onboarding')}
            title={t('showOnboarding')}
          >
            <Info className='h-4 w-4' />
          </Button>

          {/* Named after the view it leads to. Where the heights end it goes, but
              never while the map is tilted. Before the map has loaded, a tilt
              would cut short its way to where it opens. */}
          {(is3D || (mapLoaded && canShow3D && hasTerrain(center, zoom))) && (
            <Button
              variant='ghost'
              size='icon'
              className={cn(
                is3D ? BAND_ACTIVE_CLASS : BAND_GHOST_CLASS,
                'text-sm font-semibold'
              )}
              onClick={toggle3D}
              title={t(is3D ? 'tilt.to2d' : 'tilt.to3d')}
              aria-label={t(is3D ? 'tilt.to2d' : 'tilt.to3d')}
            >
              {t(is3D ? 'tilt.to2dShort' : 'tilt.to3dShort')}
            </Button>
          )}
        </div>

        {isMobile ? (
          <>
            <div
              ref={bottomOverlayRef}
              className='fixed left-4 right-4 bottom-24 z-10 flex flex-col gap-2'
            >
              <MapCredit className='right-2 bottom-full mb-1' />
              {/* Out of the way while a route is drawn: on a short phone the
                  panel and these cards left the route almost no room, and the
                  fit then slid it under the panel. Hidden, not unmounted, and
                  the wrapper stays: empty, its top is the nav's edge, which is
                  what the fit pads the bottom to. */}
              <div className={activeRoute ? 'hidden' : 'contents'}>
                <MapDock
                  {...dockProps}
                  view={dockView}
                  onViewChange={changeView}
                />
              </div>
            </div>
            {/* Recedes while the route draws instead of unmounting: the
                conditional render this replaced tore the card out of the DOM
                the instant onDrawRoute fired and put it back seconds later
                with no transition, which reads as the card closing itself.
                The right inset clears the control column (right-4 + size-11 +
                gap-2). `absolute`, not `fixed`: the inset only holds when the
                card and the column share a containing block, and this one
                keeps its mount-time innerWidth when the window is resized. */}
            {isRoutePanelOpen ? (
              <div
                ref={routePanelRef}
                className={`absolute left-3 right-[4.25rem] top-20 z-10 transition-opacity duration-base ease-standard ${isRouteAnimating ? 'pointer-events-none opacity-0' : ''}`}
              >
                <RouteToDishPanel
                  className='mx-auto'
                  plans={routeDishResult?.plans ?? []}
                  error={routeDishError}
                  isLoading={isRouteDishLoading}
                  activePlan={activeRoute?.plan ?? null}
                  activeRouteSummary={activeRouteSummary}
                  onDrawRoute={plan =>
                    setActiveRoute({
                      plan,
                      start: routeStart,
                    })
                  }
                  onClearRoute={() => setActiveRoute(null)}
                  onClose={() =>
                    closeRoutePanel(setIsRoutePanelOpen, setActiveRoute)
                  }
                  onOpenInGoogleMaps={openActiveRouteInGoogleMaps}
                />
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div
              ref={bottomOverlayRef}
              className='absolute bottom-2 left-2 z-10 flex flex-col gap-2 md:w-96'
            >
              <MapCredit className='bottom-0 left-full ml-2' />
              <MapDock
                {...dockProps}
                view={dockView}
                onViewChange={changeView}
              />
            </div>
            {isRoutePanelOpen ? (
              <div
                ref={routePanelRef}
                className={`absolute top-14 right-16 z-10 w-[24rem] transition-opacity duration-base ease-standard ${isRouteAnimating ? 'pointer-events-none opacity-0' : ''}`}
              >
                <RouteToDishPanel
                  plans={routeDishResult?.plans ?? []}
                  error={routeDishError}
                  isLoading={isRouteDishLoading}
                  activePlan={activeRoute?.plan ?? null}
                  activeRouteSummary={activeRouteSummary}
                  onDrawRoute={plan =>
                    setActiveRoute({
                      plan,
                      start: routeStart,
                    })
                  }
                  onClearRoute={() => setActiveRoute(null)}
                  onClose={() =>
                    closeRoutePanel(setIsRoutePanelOpen, setActiveRoute)
                  }
                  onOpenInGoogleMaps={openActiveRouteInGoogleMaps}
                />
              </div>
            ) : null}
          </>
        )}

        {/* Foraging spots found notification */}
        {foragingSpots.length > 0 && (
          <div className='absolute bottom-4 left-4 right-4'>
            <Card padding='compact' className='bg-secondary'>
              <div className='flex items-center gap-2'>
                <MapPin className='h-4 w-4 text-primary-text' />
                <p className='text-sm text-primary-text'>
                  {t('spotsFound', { count: foragingSpots.length })}
                </p>
              </div>
            </Card>
          </div>
        )}
      </div>

      <FeatureInfoModal
        feature={selectedFeature}
        open={isFeatureModalOpen}
        onClose={() => {
          setIsFeatureModalOpen(false);
          setSelectedFeature(null);
          setIsModalFromLocateMe(false);
        }}
        hideDirections={isModalFromLocateMe || !isOnline}
        dataNerdRegion={isOnline ? dataNerdRegion : null}
        bloomDay={isBloom ? unixDay(new Date()) + activeDay : undefined}
        spectacle={spectacle}
      />
    </>
  );
};

export default AdvancedMap;
