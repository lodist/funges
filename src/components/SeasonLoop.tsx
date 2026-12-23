import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import styles from './SeasonLoop.module.scss';

const base = import.meta.env.BASE_URL;
/** Winter lies underneath; the others sweep in over it, in this order. */
const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;

/** One beech avenue through a year (real photographs of the same road, in
 *  April, May, November and January), each season sweeping in behind a hard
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
            src={`${base}lifetime/beech-${season}.webp`}
            alt=''
            width='1280'
            height='853'
            onLoad={arrived}
            onError={arrived}
            decoding='async'
            // The others wait behind the sweep, clipped away, and a browser never
            // lazy-loads what it cannot see: they follow once winter is in.
            loading={lazy && (i === 0 || loaded === 0) ? 'lazy' : undefined}
            fetchPriority={!lazy && i === 0 ? 'high' : undefined}
          />
        ))}
        <span className={styles.front} />
      </div>
    </div>
  );
}

/** The photographer's credit, which the licence asks for: at the foot of every
 *  page that shows the loop. NOTICE.md names each photograph. */
export function SeasonCredit({ className }: { className?: string }) {
  const { t } = useTranslation('lifetime');
  return (
    <p
      className={cn(
        'text-xs text-muted-foreground [&_a]:text-inherit [&_a]:underline',
        className
      )}
    >
      {t('sources.photos')}{' '}
      <a
        href='https://github.com/lodist/funges/blob/main/NOTICE.md#beech-avenue-photographs'
        target='_blank'
        rel='noreferrer'
      >
        {'Dietmar Rabich / Wikimedia Commons'}
      </a>
      {' / '}
      <a
        href='https://creativecommons.org/licenses/by-sa/4.0/'
        target='_blank'
        rel='noreferrer'
      >
        {'CC BY-SA 4.0'}
      </a>
    </p>
  );
}
