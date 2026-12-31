import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { Geometry } from 'geojson';
import type { Map as MapLibreMap, PaddingOptions } from 'maplibre-gl';
import {
  geometryBounds,
  isHilly,
  TERRAIN_SOURCE,
  TERRAIN_SOURCE_ID,
  terrainCovers,
} from '@/lib/terrain';
import { HILLSHADE_LAYER_ID, useMapStore } from '@/store/mapStore';

const OUTLINE_ID = 'area-3d-outline';
const PITCH = 60;
/** Closer in, one area fills the screen and the mountain it lies on is lost. */
const MAX_ZOOM = 12;
const EASE_MS = 1400;

interface Options {
  /** The area whose panel is open. */
  geometry: Geometry | null;
  /** Off, the map is flat and no area offers the view. */
  enabled: boolean;
  /** The outline has to stand out on light and on dark maps. */
  dark: boolean;
  /** The parts of the map the controls cover. */
  padding: () => PaddingOptions;
}

/** False once a new theme has replaced the map. */
const isCurrent = (map: RefObject<MapLibreMap | null>, instance: MapLibreMap) =>
  map.current === instance;

/** A change between light and dark lands in the effects with the new map before
 *  its style is in, mapLoaded still true from the old one. The store holds a map
 *  only once its style is there, and mapLoaded runs the effects again then. */
const hasStyle = (instance: MapLibreMap) =>
  useMapStore.getState().mapRef === instance;

/** What goes under the labels goes under this layer. */
const firstLabel = (instance: MapLibreMap) =>
  instance.getStyle().layers.find(layer => layer.type === 'symbol')?.id;

/** The map tilted onto one area, with the land at its real height. */
export function useArea3D(
  map: RefObject<MapLibreMap | null>,
  mapLoaded: boolean,
  { geometry, enabled, dark, padding }: Options
) {
  const [area, setArea] = useState<Geometry | null>(null);
  const [hilly, setHilly] = useState<Geometry | null>(null);
  const is3D = area !== null;
  const is3DRef = useRef(is3D);
  is3DRef.current = is3D;
  const paddingRef = useRef(padding);
  paddingRef.current = padding;

  // Only hills are worth it, and the heights say where they are.
  useEffect(() => {
    const bounds = enabled && geometry && geometryBounds(geometry);
    if (!bounds || !terrainCovers(bounds)) return;
    let live = true;
    isHilly(bounds)
      .then(yes => live && yes && setHilly(geometry))
      .catch(() => {}); // no heights, no button
    return () => {
      live = false;
    };
  }, [geometry, enabled]);

  useEffect(() => {
    if (!enabled) setArea(null);
  }, [enabled]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoaded || !is3D || !hasStyle(instance)) return;
    if (!instance.getSource(TERRAIN_SOURCE_ID))
      instance.addSource(TERRAIN_SOURCE_ID, TERRAIN_SOURCE);
    instance.setTerrain({ source: TERRAIN_SOURCE_ID });
    // The relief's shadows go over the forecast's colours, which hid the shape
    // of the mountain under them.
    const layers = instance.getStyle().layers;
    const relief = layers.findIndex(layer => layer.id === HILLSHADE_LAYER_ID);
    const aboveRelief = layers[relief + 1]?.id;
    if (relief >= 0)
      instance.moveLayer(HILLSHADE_LAYER_ID, firstLabel(instance));
    // The flat map does not turn on a phone; a mountain is there to be walked
    // around.
    instance.touchZoomRotate.enableRotation();
    return () => {
      if (!isCurrent(map, instance)) return;
      instance.touchZoomRotate.disableRotation();
      if (relief >= 0) instance.moveLayer(HILLSHADE_LAYER_ID, aboveRelief);
      // The land goes down once the camera looks straight at it, where it makes
      // no difference. A finger on the map ends the move early: then at once, or
      // a phone would be left with a turned map it cannot turn back.
      instance.once('moveend', () => {
        if (is3DRef.current || !isCurrent(map, instance)) return;
        instance.setTerrain(null);
        if (instance.getPitch() || instance.getBearing())
          instance.jumpTo({ pitch: 0, bearing: 0 });
      });
      instance.easeTo({ pitch: 0, bearing: 0, duration: EASE_MS });
    };
  }, [map, mapLoaded, is3D]);

  useEffect(() => {
    const instance = map.current;
    const bounds = area && geometryBounds(area);
    if (!instance || !mapLoaded || !bounds || !hasStyle(instance)) return;
    instance.addSource(OUTLINE_ID, {
      type: 'geojson',
      data: { type: 'Feature', geometry: area, properties: {} },
    });
    instance.addLayer(
      {
        id: OUTLINE_ID,
        type: 'line',
        source: OUTLINE_ID,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': dark ? '#ffffff' : '#00280b', 'line-width': 3 },
      },
      firstLabel(instance)
    );
    instance.fitBounds(bounds, {
      padding: paddingRef.current(),
      pitch: PITCH,
      maxZoom: MAX_ZOOM,
      duration: EASE_MS,
    });
    return () => {
      if (!isCurrent(map, instance)) return;
      if (instance.getLayer(OUTLINE_ID)) instance.removeLayer(OUTLINE_ID);
      if (instance.getSource(OUTLINE_ID)) instance.removeSource(OUTLINE_ID);
    };
  }, [map, mapLoaded, area, dark]);

  const show = useCallback(() => setArea(geometry), [geometry]);
  const leave = useCallback(() => setArea(null), []);
  return {
    is3D,
    /** The open area can be seen in 3D. */
    canShow: enabled && geometry !== null && hilly === geometry,
    show,
    leave,
  };
}
