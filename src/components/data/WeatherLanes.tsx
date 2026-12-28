import { memo, useMemo, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { ForagingRow } from '@/lib/data';
import { unitIn } from '@/lib/units';
import { cn } from '@/lib/utils';
import styles from './WeatherLanes.module.scss';

type Key = 'precip_mm' | 'temp_avg' | 'humidity' | 'wind_ms' | 'pressure_hpa';

interface Lane {
  key: Key;
  name: string;
  unit: string;
  digits: number;
  className: string;
  /** The scale's ends, from the values on show. */
  scale: (low: number, high: number) => [number, number];
}

const LANES: Lane[] = [
  {
    key: 'precip_mm',
    name: 'rain',
    unit: ' mm',
    digits: 1,
    className: styles.cool,
    scale: (_, high) => [0, Math.max(5, Math.ceil(high))],
  },
  {
    key: 'temp_avg',
    name: 'temperature',
    unit: ' °C',
    digits: 1,
    className: styles.warm,
    scale: (low, high) => [Math.floor(low), Math.ceil(high)],
  },
  {
    key: 'humidity',
    name: 'humidity',
    unit: ' %',
    digits: 0,
    className: styles.cool,
    scale: low => [Math.min(50, Math.floor(low / 10) * 10), 100],
  },
  {
    key: 'wind_ms',
    name: 'wind',
    unit: ' m/s',
    digits: 1,
    className: styles.brand,
    scale: (_, high) => [0, Math.max(6, Math.ceil(high))],
  },
  {
    key: 'pressure_hpa',
    name: 'pressure',
    unit: ' hPa',
    digits: 0,
    className: styles.plain,
    scale: (low, high) => [Math.floor(low - 1), Math.ceil(high + 1)],
  },
];

/** Each lane's figures in the page's language; no reading is a dash. */
function figures(language: string) {
  const formats = [0, 1].map(
    digits =>
      new Intl.NumberFormat(language, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
  );
  return (value: number | undefined, digits: number) =>
    value == null ? '–' : formats[digits].format(value);
}

/** Runs of days that have the value: a gap in the data is a gap in the line. */
function runs(rows: ForagingRow[], keys: (keyof ForagingRow)[]) {
  const out: number[][] = [];
  let run: number[] = [];
  rows.forEach((row, i) => {
    if (keys.every(k => row[k] != null)) run.push(i);
    else if (run.length) {
      out.push(run);
      run = [];
    }
  });
  if (run.length) out.push(run);
  return out;
}

/**
 * The days' weather as five lanes on one time axis, each on its own scale; one
 * line runs through them all at the day the page shows. Pointing at a day
 * shows it everywhere on the page.
 */
export function WeatherLanes({
  rows,
  day,
  today,
  onDay,
  dayLabel,
}: {
  rows: ForagingRow[];
  /** Index of the day shown, and of today: the days after it are forecast. */
  day: number;
  today: number;
  onDay: (day: number) => void;
  dayLabel: (row: ForagingRow) => string;
}) {
  const { t, i18n } = useTranslation(['reports', 'common']);
  const count = rows.length;
  const number = useMemo(() => figures(i18n.language), [i18n.language]);

  const lanes = useMemo(
    () =>
      LANES.map(lane => {
        const keys: (keyof ForagingRow)[] =
          lane.key === 'temp_avg'
            ? ['temp_avg', 'temp_min', 'temp_max']
            : [lane.key];
        const values = rows.flatMap(r =>
          keys.map(k => r[k]).filter((v): v is number => v != null)
        );
        const [low, high] = values.length
          ? lane.scale(Math.min(...values), Math.max(...values))
          : [0, 1];
        const y = (v: number) => 100 - ((v - low) / (high - low || 1)) * 100;
        const line = (k: keyof ForagingRow) =>
          runs(rows, [k])
            .map(
              run =>
                `M${run.map(i => `${i + 0.5} ${y(rows[i][k] as number)}`).join('L')}`
            )
            .join('');
        const band =
          lane.key === 'temp_avg'
            ? runs(rows, ['temp_min', 'temp_max'])
                .map(
                  run =>
                    `M${run.map(i => `${i + 0.5} ${y(rows[i].temp_max!)}`).join('L')}L${[
                      ...run,
                    ]
                      .reverse()
                      .map(i => `${i + 0.5} ${y(rows[i].temp_min!)}`)
                      .join('L')}Z`
                )
                .join('')
            : lane.key === 'humidity'
              ? runs(rows, ['humidity'])
                  .map(
                    run =>
                      `M${run[0] + 0.5} 100L${run
                        .map(i => `${i + 0.5} ${y(rows[i].humidity!)}`)
                        .join('L')}L${run[run.length - 1] + 0.5} 100Z`
                  )
                  .join('')
              : null;
        return { ...lane, low, high, y, line: line(lane.key), band };
      }),
    [rows]
  );

  const point = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const f = (event.clientX - box.left) / Math.max(1, box.width);
    onDay(Math.min(count - 1, Math.max(0, Math.floor(f * count))));
  };
  const row = rows[day];
  const at = `${((day + 0.5) / count) * 100}%`;

  return (
    <div className={styles.lanes}>
      <p className={styles.day} aria-live='off'>
        <strong>{row ? dayLabel(row) : ''}</strong>
        {day > today ? <span>{t('now.forecast')}</span> : null}
      </p>
      {lanes.map(lane => {
        const value = row?.[lane.key];
        return (
          <div key={lane.key} className={cn(styles.lane, lane.className)}>
            <p className={styles.name}>
              <span>{t(`now.lanes.${lane.name}`)}</span>
              <strong>
                {number(value, lane.digits)}
                {value == null ? '' : unitIn(lane.unit, i18n.language)}
              </strong>
            </p>
            <div
              className={styles.plot}
              onPointerMove={point}
              onPointerDown={point}
            >
              <LaneDrawing lane={lane} rows={rows} today={today} />
              <span className={styles.top}>{number(lane.high, 0)}</span>
              <span className={styles.bottom}>{number(lane.low, 0)}</span>
              {lane.key === 'temp_avg' && lane.low < -2 && lane.high > 2 ? (
                <span className={styles.zero} style={{ top: `${lane.y(0)}%` }}>
                  {'0'}
                </span>
              ) : null}
              <span className={styles.cursor} style={{ left: at }} />
              {value != null && lane.key !== 'precip_mm' ? (
                <span
                  className={styles.dot}
                  style={{ left: at, top: `${lane.y(value)}%` }}
                />
              ) : null}
            </div>
          </div>
        );
      })}
      <DayTable rows={rows} dayLabel={dayLabel} />
    </div>
  );
}

type Drawn = Pick<Lane, 'key'> & {
  low: number;
  high: number;
  y: (value: number) => number;
  line: string;
  band: string | null;
};

// The drawings and the table stay as they are while the days play: a year has
// 365 of each.
const LaneDrawing = memo(function LaneDrawing({
  lane,
  rows,
  today,
}: {
  lane: Drawn;
  rows: ForagingRow[];
  today: number;
}) {
  const count = rows.length;
  return (
    <svg
      viewBox={`0 0 ${count} 100`}
      preserveAspectRatio='none'
      aria-hidden='true'
    >
      {count - 1 > today ? (
        <rect
          className={styles.ahead}
          x={today + 1}
          width={count - 1 - today}
          height='100'
        />
      ) : null}
      {lane.key === 'temp_avg' && lane.low < 0 && lane.high > 0 ? (
        <path className={styles.freezing} d={`M0 ${lane.y(0)}H${count}`} />
      ) : null}
      {lane.key === 'precip_mm' ? (
        rows.map((r, i) =>
          r.precip_mm ? (
            <rect
              key={r.date}
              className={styles.bar}
              x={i + 0.12}
              width='0.76'
              y={lane.y(r.precip_mm)}
              height={100 - lane.y(r.precip_mm)}
            />
          ) : null
        )
      ) : (
        <>
          {lane.band ? <path className={styles.band} d={lane.band} /> : null}
          <path className={styles.line} d={lane.line} />
        </>
      )}
    </svg>
  );
});

const DayTable = memo(function DayTable({
  rows,
  dayLabel,
}: {
  rows: ForagingRow[];
  dayLabel: (row: ForagingRow) => string;
}) {
  const { t, i18n } = useTranslation('reports');
  const number = figures(i18n.language);
  return (
    <details className={styles.table}>
      <summary className='focus-ring'>{t('now.lanes.table')}</summary>
      <div>
        <table>
          <thead>
            <tr>
              <th scope='col'>{t('now.lanes.date')}</th>
              {LANES.map(lane => (
                <th key={lane.key} scope='col'>
                  {t(`now.lanes.${lane.name}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map(r => (
              <tr key={r.date}>
                <th scope='row'>{dayLabel(r)}</th>
                {LANES.map(lane => (
                  <td key={lane.key}>
                    {number(r[lane.key], lane.digits)}
                    {r[lane.key] == null
                      ? ''
                      : unitIn(lane.unit, i18n.language)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
});
