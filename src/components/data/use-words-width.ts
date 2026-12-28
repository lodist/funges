import { useLayoutEffect, useRef, useState } from 'react';

/** How far a scene's words reach in from its left edge, for the map behind
 *  them to centre in what is left; 0 while they stand above the map. */
export function useWordsWidth() {
  const words = useRef<HTMLDivElement>(null);
  const [inset, setInset] = useState(0);
  useLayoutEffect(() => {
    const el = words.current;
    const scene = el?.parentElement;
    if (!el || !scene) return;
    const measure = () =>
      setInset(
        el.offsetWidth < scene.offsetWidth * 0.8
          ? el.offsetLeft + el.offsetWidth
          : 0
      );
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(scene);
    return () => observer.disconnect();
  }, []);
  return [words, inset] as const;
}
