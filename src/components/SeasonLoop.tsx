import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import styles from './SeasonLoop.module.scss';

const base = import.meta.env.BASE_URL;
/** Winter lies underneath; the others sweep in over it, in this order. */
const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;

/** One wild cherry through a year, each season sweeping in behind a hard
 *  front the way a season moves across the land. It rests off screen. */
export function SeasonLoop({
  className,
  lazy = false,
}: {
  className?: string;
  /** Below the first screen: load the photos when it comes near. */
  lazy?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  // It starts once every photograph is in: a season still loading would pop
  // in after its sweep had passed.
  const [loaded, setLoaded] = useState(0);
  const arrived = () => setLoaded(n => n + 1);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(([entry]) =>
      setAway(!entry.isIntersecting)
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={cn(
        styles.loop,
        (away || loaded < SEASONS.length) && styles.away,
        className
      )}
      aria-hidden='true'
    >
      <div className={styles.zoom}>
        {SEASONS.map((season, i) => (
          <img
            key={season}
            className={styles[season]}
            src={`${base}lifetime/season-${season}.webp`}
            alt=''
            width='1280'
            height='853'
            onLoad={arrived}
            onError={arrived}
            decoding='async'
            loading={lazy ? 'lazy' : undefined}
            fetchPriority={!lazy && i === 0 ? 'high' : undefined}
          />
        ))}
        <span className={styles.front} />
      </div>
    </div>
  );
}
