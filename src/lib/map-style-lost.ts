import type { Map } from 'maplibre-gl';

/**
 * Calls `rebuild` when `map` is on screen but has lost its style for good.
 *
 * MapLibre restores a lost WebGL context by itself, but reloads the style only
 * on the next animation frame, and a hidden page gets none. A second loss
 * before then (Android can kill the GPU process twice while the app sits in
 * the background) leaves the map with no style: blank until a reload. The page
 * then makes a new map, as a theme switch does.
 *
 * Returns the clean-up, to run when the map is removed.
 *
 * ponytail: reads MapLibre's own `style` field; drop this once a second loss
 * keeps the style (maplibre-gl 6.9 does not).
 */
export function onStyleLost(map: Map, rebuild: () => void) {
  const check = () => {
    if (document.visibilityState === 'visible' && !map.style) rebuild();
  };
  document.addEventListener('visibilitychange', check);
  map.on('webglcontextrestored', check);
  return () => {
    document.removeEventListener('visibilitychange', check);
    map.off('webglcontextrestored', check);
  };
}
