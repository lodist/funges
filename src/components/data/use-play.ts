import { useCallback, useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '@/lib/motion';

const HOLD_MS = 500;

/**
 * Plays through steps `first` to `last` while its element is on screen.
 * `loop` starts over at the end; otherwise it plays once and rests at `rest`.
 * A loop's first run begins at `from`.
 * It starts by itself (not under reduced motion); a press on the strip or on
 * Pause takes over. Any other press or key holds it for a moment: drawing a day
 * is work, and a slow phone would answer the tap only after it.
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
  /** At `rest` because a run ended there (or motion is off), not because the
   *  reader chose that step. */
  const resting = useRef(true);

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
    resting.current = still;
    setValue(position.current);
    setPlaying(!still);
  }, [ready, from, rest]);

  // Another window, place or mushroom rests somewhere else.
  useEffect(() => {
    if (!resting.current) return;
    position.current = rest;
    setValue(rest);
  }, [rest]);

  useEffect(() => {
    if (!playing || !onScreen) return;
    const pace = (last - first + 1) / (seconds * 1000);
    let frame = 0;
    let before = performance.now();
    let heldUntil = 0;
    const hold = () => {
      heldUntil = performance.now() + HOLD_MS;
    };
    const step = (now: number) => {
      if (now < heldUntil) {
        before = now;
        frame = requestAnimationFrame(step);
        return;
      }
      // A tab left in the background doesn't jump ahead on return.
      position.current += Math.min(100, now - before) * pace;
      before = now;
      if (position.current >= last + 1) {
        if (loop) position.current = first;
        else {
          position.current = rest;
          resting.current = true;
          setValue(rest);
          setPlaying(false);
          return;
        }
      }
      setValue(Math.floor(position.current));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    const presses = ['pointerdown', 'pointerup', 'keydown'] as const;
    for (const press of presses)
      window.addEventListener(press, hold, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      for (const press of presses)
        window.removeEventListener(press, hold, { capture: true });
    };
  }, [playing, onScreen, first, last, rest, seconds, loop]);

  const seek = useCallback((to: number) => {
    position.current = to;
    resting.current = false;
    setValue(to);
    setPlaying(false);
  }, []);
  const toggle = useCallback(() => {
    // A run that ended plays from the start again, not on from where it rests.
    if (!playing && !loop && (resting.current || position.current >= last))
      position.current = first;
    resting.current = false;
    setPlaying(!playing);
  }, [playing, first, last, loop]);
  /** Plays from the start again: a new window or place. */
  const restart = useCallback(
    (from: number) => {
      const still = prefersReducedMotion();
      position.current = still ? rest : from;
      resting.current = still;
      setValue(position.current);
      setPlaying(!still);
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
