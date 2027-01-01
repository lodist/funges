import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlay } from '@/components/data/use-play';
import { prefersReducedMotion } from '@/lib/motion';

vi.mock('@/lib/motion', async original => ({
  ...(await original<typeof import('@/lib/motion')>()),
  prefersReducedMotion: vi.fn(() => false),
}));

/** Ten days, today the seventh: 100 ms a day. */
const DAYS = { first: 0, last: 9, rest: 6, seconds: 1 };

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.mocked(prefersReducedMotion).mockReturnValue(false);
});

describe('usePlay', () => {
  it('plays once from the first day and rests on today', () => {
    const { result } = renderHook(() => usePlay(DAYS));
    expect(result.current.value).toBe(0);
    expect(result.current.playing).toBe(true);
    wait(1500);
    expect(result.current.value).toBe(6);
    expect(result.current.playing).toBe(false);
  });

  it('plays from the first day again after a run', () => {
    const { result } = renderHook(() => usePlay(DAYS));
    wait(1500);
    act(() => result.current.toggle());
    wait(150);
    expect(result.current.playing).toBe(true);
    expect(result.current.value).toBeLessThan(3);
  });

  it('holds for a moment while the reader taps elsewhere, then plays on', () => {
    const { result } = renderHook(() => usePlay({ ...DAYS, loop: true }));
    const before = result.current.value;
    window.dispatchEvent(new Event('pointerdown'));
    wait(400);
    expect(result.current.value).toBe(before);
    expect(result.current.playing).toBe(true);
    wait(400);
    expect(result.current.value).not.toBe(before);
  });

  it('plays on from a day the reader chose', () => {
    const { result } = renderHook(() => usePlay(DAYS));
    act(() => result.current.seek(4));
    expect(result.current.playing).toBe(false);
    act(() => result.current.toggle());
    wait(50);
    expect(result.current.value).toBeGreaterThanOrEqual(4);
  });

  it('under reduced motion stands on today, whatever the window', () => {
    vi.mocked(prefersReducedMotion).mockReturnValue(true);
    const { result, rerender } = renderHook(props => usePlay(props), {
      initialProps: DAYS,
    });
    expect(result.current.value).toBe(6);
    expect(result.current.playing).toBe(false);
    act(() => result.current.restart(0));
    rerender({ ...DAYS, last: 32, rest: 29 });
    expect(result.current.value).toBe(29);
    expect(result.current.playing).toBe(false);
  });

  it('keeps the day the reader chose when today moves', () => {
    vi.mocked(prefersReducedMotion).mockReturnValue(true);
    const { result, rerender } = renderHook(props => usePlay(props), {
      initialProps: DAYS,
    });
    act(() => result.current.seek(2));
    rerender({ ...DAYS, rest: 7 });
    expect(result.current.value).toBe(2);
  });
});
