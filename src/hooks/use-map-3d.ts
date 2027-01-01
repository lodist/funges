import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import {
  isTooFarFor3D,
  shadowPaint,
  SHADOWS,
  TERRAIN_SOURCE,
  TERRAIN_SOURCE_ID,
} from '@/lib/terrain';
import { HILLSHADE_LAYER_ID, useMapStore } from '@/store/mapStore';

const PITCH = 60;
const EASE_MS = 1400;

/** False once a new theme has replaced the map. */
const isCurrent = (map: RefObject<MapLibreMap | null>, instance: MapLibreMap) =>
  map.current === instance;

/** The map tilted, with the land at its real height. Switched off by `enabled`,
 *  or zoomed out too far to see a mountain, it goes flat and stays flat. */
export function useMap3D(
  map: RefObject<MapLibreMap | null>,
  mapLoaded: boolean,
  enabled: boolean
) {
  const [is3D, setIs3D] = useState(false);
  const is3DRef = useRef(is3D);
  is3DRef.current = is3D;

  useEffect(() => {
    if (!enabled) setIs3D(false);
  }, [enabled]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapLoaded || !is3D) return;
    // The store holds a map only once its style is there; mapLoaded can still
    // speak of the one a new theme replaced, and runs this again then.
    if (useMapStore.getState().mapRef !== instance) return;
    if (!instance.getSource(TERRAIN_SOURCE_ID))
      instance.addSource(TERRAIN_SOURCE_ID, TERRAIN_SOURCE);
    // The relief's shadows go over the forecast's colours, which hid the shape
    // of the mountains under them.
    const layers = instance.getStyle().layers;
    const relief = layers.findIndex(layer => layer.id === HILLSHADE_LAYER_ID);
    const aboveRelief = layers[relief + 1]?.id;
    const labels = layers.find(layer => layer.type === 'symbol')?.id;
    if (relief >= 0) instance.moveLayer(HILLSHADE_LAYER_ID, labels);
    const opacity = instance.getPaintProperty(
      HILLSHADE_LAYER_ID,
      'raster-opacity'
    );
    for (const { id, source } of SHADOWS) {
      instance.addSource(id, source);
      instance.addLayer(
        {
          id,
          type: 'hillshade',
          source: id,
          paint: shadowPaint(Number(opacity)),
        },
        labels
      );
    }
    useMapStore.getState().updateVisibleLayers();
    // The flat map does not turn on a phone; a mountain is there to be walked
    // around.
    instance.touchZoomRotate.enableRotation();
    const raise = () => {
      instance.setTerrain({ source: TERRAIN_SOURCE_ID });
      instance.easeTo({ pitch: PITCH, duration: EASE_MS });
    };
    // Tilting would end a flight halfway, such as the one to where the map opens.
    if (instance.isMoving() && !instance.getPitch())
      instance.once('moveend', raise);
    else raise();
    // Once the fingers are off the map: a move of its own would end theirs.
    const flattenFarOut = () => {
      if (isTooFarFor3D(instance.getZoom())) setIs3D(false);
    };
    instance.on('moveend', flattenFarOut);
    return () => {
      instance.off('moveend', raise);
      instance.off('moveend', flattenFarOut);
      if (!isCurrent(map, instance)) return;
      instance.touchZoomRotate.disableRotation();
      if (relief >= 0) instance.moveLayer(HILLSHADE_LAYER_ID, aboveRelief);
      for (const { id } of SHADOWS) {
        instance.removeLayer(id);
        instance.removeSource(id);
      }
      // The land goes down once the camera looks straight at it, where it makes
      // no difference. A finger on the map ends the move early: then at once, or
      // a phone would be left with a turned map it cannot turn back.
      instance.easeTo({ pitch: 0, bearing: 0, duration: EASE_MS });
      instance.once('moveend', () => {
        if (is3DRef.current || !isCurrent(map, instance)) return;
        instance.setTerrain(null);
        if (instance.getPitch() || instance.getBearing())
          instance.jumpTo({ pitch: 0, bearing: 0 });
      });
    };
  }, [map, mapLoaded, is3D]);

  const toggle = useCallback(() => setIs3D(on => !on), []);
  return { is3D, toggle };
}
