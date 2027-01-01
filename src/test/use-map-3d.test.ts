import { act, renderHook } from '@testing-library/react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { describe, expect, it, vi } from 'vitest';
import { useMap3D } from '@/hooks/use-map-3d';
import { useMapStore } from '@/store/mapStore';

/** Enough of a map to say what is on it and where it looks. */
function fakeMap() {
  const layers = ['land', 'hillshade', 'water', 'oyster', 'labels'];
  const sources = new Set<string>();
  const ended: Array<() => void> = [];
  const listeners = new Set<() => void>();
  const state = {
    pitch: 0,
    bearing: 0,
    zoom: 10,
    moving: false,
    terrain: null as unknown,
  };
  const place = (id: string, before?: string) =>
    layers.splice(before ? layers.indexOf(before) : layers.length, 0, id);
  const drop = (id: string) => layers.splice(layers.indexOf(id), 1);
  const map = {
    getStyle: () => ({
      layers: layers.map(id => ({
        id,
        type: id === 'labels' ? 'symbol' : 'fill',
      })),
    }),
    getSource: (id: string) => (sources.has(id) ? {} : undefined),
    addSource: (id: string) => sources.add(id),
    removeSource: (id: string) => sources.delete(id),
    addLayer: ({ id }: { id: string }, before?: string) => place(id, before),
    removeLayer: drop,
    getPaintProperty: () => 0.7,
    moveLayer: (id: string, before?: string) => {
      drop(id);
      place(id, before);
    },
    setTerrain: (terrain: unknown) => (state.terrain = terrain),
    touchZoomRotate: { enableRotation: vi.fn(), disableRotation: vi.fn() },
    easeTo: vi.fn(),
    jumpTo: vi.fn((to: object) => Object.assign(state, to)),
    getPitch: () => state.pitch,
    getBearing: () => state.bearing,
    getZoom: () => state.zoom,
    isMoving: () => state.moving,
    on: (_: string, then: () => void) => listeners.add(then),
    off: (_: string, then: () => void) => listeners.delete(then),
    once: (_: string, then: () => void) => ended.push(then),
  };
  return {
    map: map as unknown as MapLibreMap,
    calls: map,
    layers,
    state,
    settle: () => [...listeners, ...ended.splice(0)].forEach(then => then()),
  };
}

const START = ['land', 'hillshade', 'water', 'oyster', 'labels'];

function setup() {
  const fake = fakeMap();
  const ref = { current: fake.map as MapLibreMap | null };
  const updateVisibleLayers = vi.fn();
  useMapStore.setState({ mapRef: fake.map, updateVisibleLayers });
  const view = renderHook(
    (props: { enabled: boolean; loaded: boolean }) =>
      useMap3D(ref, props.loaded, props.enabled),
    { initialProps: { enabled: true, loaded: true } }
  );
  return { ...fake, ...view, ref, updateVisibleLayers };
}

const TILT = expect.objectContaining({ pitch: 60 });
const FLAT = expect.objectContaining({ pitch: 0, bearing: 0 });

describe('useMap3D', () => {
  it('raises the land, tilts the map and puts everything back', () => {
    const { result, state, layers, calls, settle, updateVisibleLayers } =
      setup();
    expect(calls.easeTo).not.toHaveBeenCalled();
    act(() => result.current.toggle());
    expect(result.current.is3D).toBe(true);
    expect(state.terrain).toEqual({ source: 'terrain' });
    expect(calls.easeTo).toHaveBeenLastCalledWith(TILT);
    expect(calls.touchZoomRotate.enableRotation).toHaveBeenCalled();
    // The shadows over the forecast, the labels over both.
    expect(layers).toEqual([
      'land',
      'water',
      'oyster',
      'hillshade',
      'hillshade_anz',
      'hillshade_ru',
      'labels',
    ]);
    // Shadows switched off in the map's settings stay off.
    expect(updateVisibleLayers).toHaveBeenCalled();

    Object.assign(state, { pitch: 60, bearing: 40 }); // turned by hand
    act(() => result.current.toggle());
    expect(calls.easeTo).toHaveBeenLastCalledWith(FLAT);
    expect(calls.touchZoomRotate.disableRotation).toHaveBeenCalled();
    expect(layers).toEqual(START);
    expect(state.terrain).not.toBeNull(); // the land stays up while it moves
    settle(); // cut short by a finger, still tilted and turned
    expect(state).toMatchObject({ pitch: 0, bearing: 0, terrain: null });
  });

  it('keeps the land up when 3D comes back before the move ends', () => {
    const { result, state, settle } = setup();
    act(() => result.current.toggle());
    act(() => result.current.toggle());
    act(() => result.current.toggle());
    settle();
    expect(state.terrain).toEqual({ source: 'terrain' });
  });

  it('lets the map arrive before it tilts', () => {
    const { result, state, calls, settle } = setup();
    state.moving = true;
    act(() => result.current.toggle());
    expect(calls.easeTo).not.toHaveBeenCalled();
    state.moving = false;
    act(settle);
    expect(state.terrain).toEqual({ source: 'terrain' });
    expect(calls.easeTo).toHaveBeenLastCalledWith(TILT);
  });

  it('goes flat when it is switched off, and stays flat', () => {
    const { result, rerender, calls } = setup();
    act(() => result.current.toggle());
    rerender({ enabled: false, loaded: true });
    expect(result.current.is3D).toBe(false);
    expect(calls.easeTo).toHaveBeenLastCalledWith(FLAT);
    rerender({ enabled: true, loaded: true });
    expect(result.current.is3D).toBe(false);
  });

  it('goes flat once the map is zoomed out past where 3D is on offer', () => {
    const { result, state, calls, settle } = setup();
    act(() => result.current.toggle());
    state.zoom = 6.95; // the raised land itself moves the camera a little
    act(settle);
    expect(result.current.is3D).toBe(true);
    state.zoom = 6.5;
    act(settle);
    expect(result.current.is3D).toBe(false);
    expect(calls.easeTo).toHaveBeenLastCalledWith(FLAT);
    act(settle);
    expect(state.terrain).toBeNull();
    state.zoom = 10; // back in: it is the visitor's to switch on again
    act(settle);
    expect(result.current.is3D).toBe(false);
  });

  it('comes back on the new map after a change of theme', () => {
    const { result, rerender, ref, calls } = setup();
    act(() => result.current.toggle());
    const next = fakeMap();
    ref.current = next.map;
    useMapStore.setState({ mapRef: null });
    rerender({ enabled: true, loaded: false });
    expect(calls.easeTo).toHaveBeenCalledTimes(1); // the old map is gone
    // `loaded` can speak of the old map while the new one has no style yet.
    rerender({ enabled: true, loaded: true });
    expect(next.layers).toEqual(START);
    rerender({ enabled: true, loaded: false });
    useMapStore.setState({ mapRef: next.map });
    rerender({ enabled: true, loaded: true });
    expect(next.state.terrain).toEqual({ source: 'terrain' });
    expect(next.calls.easeTo).toHaveBeenLastCalledWith(TILT);
  });
});
