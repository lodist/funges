import { useCallback, useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '@/lib/motion';

/**
 * Plays through steps `first` to `last` while its element is on screen.
 * `loop` starts over at the end; otherwise it plays once and rests at `rest`.
 * A loop's first run begins at `from`.
 * It starts by itself (not under reduced motion); a press on the strip or on
 * Pause takes over.
 */
export function usePlay({
  first,
  last,
  rest,
  seconds,
  loop = false,
  from = loop ? rest : first,
  ready = true,
}: {
  first: number;
  last: number;
  rest: number;
  /** How long one run takes, whatever the number of steps. */
  seconds: number;
  loop?: boolean;
  from?: number;
  /** Data to play has arrived. */
  ready?: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(rest);
  const [playing, setPlaying] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const started = useRef(false);
  const position = useRef(rest);

  useEffect(() => {
    const el = stage.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(([entry]) =>
      setOnScreen(entry.isIntersecting)
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [ready]);

  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const still = prefersReducedMotion();
    position.current = still ? rest : from;
    setValue(position.current);
    setPlaying(!still);
  }, [ready, from, rest]);

  useEffect(() => {
    if (!playing || !onScreen) return;
    const pace = (last - first + 1) / (seconds * 1000);
    let frame = 0;
    let before = performance.now();
    const step = (now: number) => {
      // A tab left in the background doesn't jump ahead on return.
      position.current += Math.min(100, now - before) * pace;
      before = now;
      if (position.current >= last + 1) {
        if (loop) position.current = first;
        else {
          position.current = rest;
          setValue(rest);
          setPlaying(false);
          return;
        }
      }
      setValue(Math.floor(position.current));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, onScreen, first, last, rest, seconds, loop]);

  const seek = useCallback((to: number) => {
    position.current = to;
    setValue(to);
    setPlaying(false);
  }, []);
  const toggle = useCallback(() => {
    setPlaying(was => {
      if (!was && !loop && position.current >= last) position.current = first;
      return !was;
    });
  }, [first, last, loop]);
  /** Plays from the start again: a new window or place. */
  const restart = useCallback(
    (from: number) => {
      position.current = prefersReducedMotion() ? rest : from;
      setValue(position.current);
      setPlaying(!prefersReducedMotion());
    },
    [rest]
  );

  return {
    stage,
    value: Math.min(last, Math.max(first, value)),
    playing,
    seek,
    toggle,
    restart,
  };
}
