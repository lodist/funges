import { memo, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { AtlasCurve } from '@/lib/season-atlas';
import { type DaySpan, YEAR_DAYS, seasonRows } from '@/lib/season-year';
import { cn } from '@/lib/utils';
import styles from './Report.module.scss';
import own from './SeasonCalendar.module.scss';
import { useDayWords } from './use-atlas';

/** The season's days on a year-wide track; one over New Year is two pieces. */
function spanPieces([from, to]: DaySpan): [number, number][] {
  return from <= to
    ? [[from, to]]
    : [
        [from, YEAR_DAYS],
        [1, to],
      ];
}

/** Main seasons under one another, the earliest first, with a day running
 *  through them all: one mushroom place by place, or one place's mushrooms. */
export function SeasonCalendar({
  title,
  text,
  curves,
  shown = Infinity,
  day,
  current,
  nameOf,
  hrefOf,
}: {
  title: string;
  text?: string;
  curves: [string, AtlasCurve][];
  /** Rows before "Show all". */
  shown?: number;
  day: number;
  current: string;
  nameOf: (id: string) => string;
  hrefOf: (id: string) => string;
}) {
  const { t } = useTranslation('reports');
  const words = useDayWords();
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    // The best known first; the one the map is on always among them.
    const listed = all
      ? curves
      : [...curves]
          .sort(
            ([a, x], [b, y]) =>
              Number(b === current) - Number(a === current) ||
              y.records - x.records
          )
          .slice(0, shown);
    return seasonRows(listed).rows;
  }, [curves, all, current, shown]);

  return (
    <section className={cn(styles.section, own.later)}>
      <div className={styles.intro}>
        <h2>{title}</h2>
        {text ? <p>{text}</p> : null}
        {curves.length > shown ? (
          <Button variant='outline' onClick={() => setAll(was => !was)}>
            {all
              ? t('season.places.fewer')
              : t('season.places.all', { count: curves.length })}
          </Button>
        ) : null}
      </div>
      <div className={cn(styles.body, own.calendar)}>
        <ul>
          {rows.map(row => {
            const on = row.spans.some(([from, to]) =>
              from <= to ? day >= from && day <= to : day >= from || day <= to
            );
            return (
              <SeasonRow
                key={row.id}
                href={hrefOf(row.id)}
                name={nameOf(row.id)}
                spans={row.spans}
                current={row.id === current}
                on={on}
              />
            );
          })}
        </ul>
        <div className={own.months} aria-hidden='true'>
          <span className={own.cursor} style={{ left: at(day) }} />
          {Array.from({ length: 12 }, (_, m) => (
            <span key={m}>{words.letter(m)}</span>
          ))}
        </div>
      </div>
    </section>
  );
}

const at = (day: number) => `${((day - 1) / YEAR_DAYS) * 100}%`;

const SeasonRow = memo(function SeasonRow({
  href,
  name,
  spans,
  current,
  on,
}: {
  href: string;
  name: string;
  spans: DaySpan[];
  current: boolean;
  /** In season on the calendar's day. */
  on: boolean;
}) {
  const words = useDayWords();
  return (
    <li>
      <Link
        to={href}
        aria-current={current ? 'true' : undefined}
        className={cn(own.placeRow, on && own.on, 'focus-ring')}
      >
        <span>{name}</span>
        <span className={own.track} aria-hidden='true'>
          {spans.flatMap(spanPieces).map(([from, to]) => (
            <span
              key={from}
              style={{
                left: at(from),
                width: `${((to - from + 1) / YEAR_DAYS) * 100}%`,
              }}
            />
          ))}
        </span>
        <span className='sr-only'>
          {spans
            .map(
              ([from, to]) => `${words.dayLong(from)} – ${words.dayLong(to)}`
            )
            .join(', ')}
        </span>
      </Link>
    </li>
  );
});
