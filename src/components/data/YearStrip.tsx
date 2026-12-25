import { useMemo } from 'react';
import { YEAR_DAYS } from '@/lib/season-year';
import { cn } from '@/lib/utils';
import styles from './DayStrip.module.scss';
import { useDayWords } from './use-atlas';
import { useScrub } from './use-scrub';

/** The year as a curve to press or drag through: `values` are its 365 days,
 *  0-1, the stretches from `lit` up in the lighter green. */
export function YearStrip({
  values,
  lit = 0,
  day,
  today,
  onDay,
  label,
}: {
  values: number[];
  lit?: number;
  /** 1-365, like `today`. */
  day: number;
  today: number;
  onDay: (day: number) => void;
  label: string;
}) {
  const words = useDayWords();
  const scrub = useScrub({
    min: 1,
    max: YEAR_DAYS,
    value: day,
    onChange: onDay,
    label,
    valueText: words.dayLong(day),
  });
  const { all, on } = useMemo(() => {
    const y = (v: number) => (100 - v * 100).toFixed(1);
    const area = (from: number, to: number) =>
      `M${from} 100${values
        .slice(from, to + 1)
        .map((v, i) => `L${from + i} ${y(v)}`)
        .join('')}L${to} 100Z`;
    const runs: string[] = [];
    let from = -1;
    values.forEach((v, i) => {
      if (v >= lit && v > 0 && from < 0) from = i;
      const ends = from >= 0 && (v < lit || v <= 0 || i === values.length - 1);
      if (ends) {
        runs.push(area(from, v >= lit && v > 0 ? i : i - 1));
        from = -1;
      }
    });
    return { all: area(0, values.length - 1), on: runs.join('') };
  }, [values, lit]);
  const at = (d: number) => `${((d - 0.5) / YEAR_DAYS) * 100}%`;
  const month = new Date(2026, 0, day).getMonth();
  return (
    <div className={cn(styles.strip, 'focus-ring')} {...scrub}>
      <svg
        className={styles.curve}
        viewBox={`0 0 ${YEAR_DAYS - 1} 100`}
        preserveAspectRatio='none'
        aria-hidden='true'
      >
        <path className={styles.off} d={all} />
        <path className={styles.on} d={on} />
        <path className={styles.base} d={`M0 100H${YEAR_DAYS}`} />
      </svg>
      <span className={styles.now} style={{ left: at(today) }} />
      <span className={styles.cursor} style={{ left: at(day) }} />
      <span className={styles.months} aria-hidden='true'>
        {Array.from({ length: 12 }, (_, m) => (
          <span key={m} className={cn(m === month && styles.month)}>
            {words.letter(m)}
          </span>
        ))}
      </span>
    </div>
  );
}
