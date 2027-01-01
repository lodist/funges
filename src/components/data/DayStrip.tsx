import type { ForagingRow } from '@/lib/data';
import { cn } from '@/lib/utils';
import styles from './DayStrip.module.scss';
import { useScrub } from './use-scrub';

/** The days as rain, a bar each, to press or drag through: up to today solid,
 *  the forecast hollow. */
export function DayStrip({
  rows,
  day,
  today,
  onDay,
  label,
  dayLabel,
  todayLabel,
}: {
  rows: ForagingRow[];
  day: number;
  today: number;
  onDay: (day: number) => void;
  label: string;
  dayLabel: (row: ForagingRow) => string;
  todayLabel: string;
}) {
  const count = rows.length;
  const most = Math.max(5, ...rows.map(r => r.precip_mm ?? 0));
  const scrub = useScrub({
    min: 0,
    max: count - 1,
    value: day,
    onChange: onDay,
    label,
    valueText: rows[day] ? dayLabel(rows[day]) : '',
  });
  const at = (i: number) => `${((i + 0.5) / count) * 100}%`;
  return (
    <div className={cn(styles.strip, 'focus-ring')} {...scrub}>
      <div className={styles.bars} aria-hidden='true'>
        {rows.map((row, i) => (
          <span
            key={row.date}
            className={cn(i > today && styles.ahead, i <= day && styles.past)}
            style={{
              left: `${(i / count) * 100}%`,
              width: `${100 / count}%`,
              height: `${Math.max(2, ((row.precip_mm ?? 0) / most) * 100)}%`,
            }}
          />
        ))}
      </div>
      <span className={styles.cursor} style={{ left: at(day) }} />
      <span className={styles.first} aria-hidden='true'>
        {rows[0] ? dayLabel(rows[0]) : ''}
      </span>
      <span
        className={styles.today}
        // Near the right edge its end, not its middle, stands at the day.
        style={
          today / count > 0.9
            ? { right: `${100 - ((today + 1) / count) * 100}%` }
            : { left: at(today), transform: 'translateX(-50%)' }
        }
        aria-hidden='true'
      >
        {todayLabel}
      </span>
    </div>
  );
}
