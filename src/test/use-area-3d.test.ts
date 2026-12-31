import { act, renderHook, waitFor } from '@testing-library/react';
import type { Geometry } from 'geojson';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useArea3D } from '@/hooks/use-area-3d';
import { isHilly } from '@/lib/terrain';
import { useMapStore } from '@/store/mapStore';

vi.mock('@/lib/terrain', async original => ({
  ...(await original<typeof import('@/lib/terrain')>()),
  isHilly: vi.fn(async () => true),
}));

const square = (lng: number): Geometry => ({
  type: 'Polygon',
  coordinates: [
    [
      [lng, 46],
      [lng + 0.1, 46],
      [lng + 0.1, 46.1],
      [lng, 46],
    ],
  ],
});

/** Enough of a map to say what is on it and where it looks. */
function fakeMap() {
  const layers = ['land', 'hillshade', 'water', 'oyster', 'labels'];
  const sources = new Set<string>();
  const ended: Array<() => void> = [];
  const state = { pitch: 0, bearing: 0, terrain: null as unknown };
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
    getLayer: (id: string) => (layers.includes(id) ? {} : undefined),
    addLayer: ({ id }: { id: string }, before?: string) => place(id, before),
    removeLayer: drop,
    moveLayer: (id: string, before?: string) => {
      drop(id);
      place(id, before);
    },
    setTerrain: (terrain: unknown) => (state.terrain = terrain),
    touchZoomRotate: { enableRotation: vi.fn(), disableRotation: vi.fn() },
    fitBounds: vi.fn((_: unknown, to: { pitch: number }) =>
      Object.assign(state, { pitch: to.pitch })
    ),
    easeTo: vi.fn(),
    jumpTo: vi.fn((to: object) => Object.assign(state, to)),
    getPitch: () => state.pitch,
    getBearing: () => state.bearing,
    once: (_: string, then: () => void) => ended.push(then),
  };
  return {
    map: map as unknown as MapLibreMap,
    calls: map,
    layers,
    state,
    settle: () => ended.splice(0).forEach(then => then()),
  };
}

const START = ['land', 'hillshade', 'water', 'oyster', 'labels'];
const padding = () => ({ top: 0, bottom: 0, left: 0, right: 0 });

function setup(geometry: Geometry | null = square(8)) {
  const fake = fakeMap();
  const ref = { current: fake.map as MapLibreMap | null };
  useMapStore.setState({ mapRef: fake.map });
  const view = renderHook(
    (props: {
      geometry: Geometry | null;
      enabled: boolean;
      loaded: boolean;
      dark?: boolean;
    }) => useArea3D(ref, props.loaded, { dark: false, ...props, padding }),
    { initialProps: { geometry, enabled: true, loaded: true } }
  );
  return { ...fake, ...view, ref };
}

describe('useArea3D', () => {
  beforeEach(() => vi.mocked(isHilly).mockResolvedValue(true));

  it('offers the view for a hilly area only', async () => {
    const hilly = setup();
    await waitFor(() => expect(hilly.result.current.canShow).toBe(true));

    vi.mocked(isHilly).mockResolvedValue(false);
    const plain = setup(square(9));
    await act(async () => {});
    expect(plain.result.current.canShow).toBe(false);
  });

  it('does not ask for heights past the Alps', async () => {
    vi.mocked(isHilly).mockClear();
    const { result } = setup(square(-3));
    await act(async () => {});
    expect(isHilly).not.toHaveBeenCalled();
    expect(result.current.canShow).toBe(false);
  });

  it('raises the land, tilts onto the area and puts everything back', async () => {
    const { result, state, layers, calls, settle } = setup();
    act(() => result.current.show());
    expect(result.current.is3D).toBe(true);
    expect(state.terrain).toEqual({ source: 'terrain' });
    expect(state.pitch).toBe(60);
    expect(calls.touchZoomRotate.enableRotation).toHaveBeenCalled();
    // The shadows over the forecast, the outline over both, labels on top.
    expect(layers).toEqual([
      'land',
      'water',
      'oyster',
      'hillshade',
      'area-3d-outline',
      'labels',
    ]);

    state.bearing = 40; // turned by hand
    act(() => result.current.leave());
    expect(calls.touchZoomRotate.disableRotation).toHaveBeenCalled();
    expect(layers).toEqual(START);
    expect(state.terrain).not.toBeNull(); // the land stays up while it moves
    settle();
    expect(state).toEqual({ pitch: 0, bearing: 0, terrain: null });
  });

  it('keeps the land up when the view comes back before the move ends', () => {
    const { result, state, settle } = setup();
    act(() => result.current.show());
    act(() => result.current.leave());
    act(() => result.current.show());
    settle();
    expect(state.terrain).toEqual({ source: 'terrain' });
    expect(state.pitch).toBe(60);
  });

  it('goes from one area to the next without going flat', () => {
    const { result, rerender, calls, layers } = setup();
    act(() => result.current.show());
    rerender({ geometry: square(9), enabled: true, loaded: true });
    act(() => result.current.show());
    expect(calls.fitBounds).toHaveBeenCalledTimes(2);
    expect(calls.easeTo).not.toHaveBeenCalled();
    expect(layers.filter(id => id === 'area-3d-outline')).toHaveLength(1);
  });

  it('goes flat when the view is switched off, and stays flat', () => {
    const { result, rerender } = setup();
    act(() => result.current.show());
    rerender({ geometry: null, enabled: false, loaded: true });
    expect(result.current.is3D).toBe(false);
    rerender({ geometry: null, enabled: true, loaded: true });
    expect(result.current.is3D).toBe(false);
  });

  it('comes back on the new map after a change of theme', () => {
    const { result, rerender, ref, calls } = setup();
    act(() => result.current.show());
    // From light to dark, the new map is there before its style, while
    // `loaded` still speaks of the old one.
    const next = fakeMap();
    ref.current = next.map;
    useMapStore.setState({ mapRef: null });
    const theme = { geometry: null, enabled: true, dark: true };
    rerender({ ...theme, loaded: true });
    expect(next.layers).toEqual(START);
    rerender({ ...theme, loaded: false });
    expect(calls.easeTo).not.toHaveBeenCalled(); // the old map is gone
    useMapStore.setState({ mapRef: next.map });
    rerender({ ...theme, loaded: true });
    expect(next.state.terrain).toEqual({ source: 'terrain' });
    expect(next.state.pitch).toBe(60);
    expect(next.layers).toContain('area-3d-outline');
  });
});
