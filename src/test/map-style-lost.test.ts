import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Map } from 'maplibre-gl';
import { onStyleLost } from '@/lib/map-style-lost';

/** A map as onStyleLost sees it: its style, and one event. */
function fakeMap(style: object | null) {
  const listeners = new Set<() => void>();
  const map = {
    style,
    on: (_: string, f: () => void) => listeners.add(f),
    off: (_: string, f: () => void) => listeners.delete(f),
  };
  return {
    map: map as unknown as Map,
    restored: () => listeners.forEach(f => f()),
  };
}
const see = (state: DocumentVisibilityState) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('onStyleLost', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rebuilds a map back on screen without its style', () => {
    const rebuild = vi.fn();
    const stop = onStyleLost(fakeMap(null).map, rebuild);
    see('hidden');
    expect(rebuild).not.toHaveBeenCalled();
    see('visible');
    expect(rebuild).toHaveBeenCalledOnce();
    stop();
  });

  it('rebuilds after a restore on screen that brought no style', () => {
    const rebuild = vi.fn();
    const { map, restored } = fakeMap(null);
    const stop = onStyleLost(map, rebuild);
    restored();
    expect(rebuild).toHaveBeenCalledOnce();
    stop();
  });

  it('leaves a map that kept its style alone', () => {
    const rebuild = vi.fn();
    const { map, restored } = fakeMap({});
    const stop = onStyleLost(map, rebuild);
    see('visible');
    restored();
    expect(rebuild).not.toHaveBeenCalled();
    stop();
  });

  it('stops watching once the map is removed', () => {
    const rebuild = vi.fn();
    const { map, restored } = fakeMap(null);
    onStyleLost(map, rebuild)();
    see('visible');
    restored();
    expect(rebuild).not.toHaveBeenCalled();
  });
});
