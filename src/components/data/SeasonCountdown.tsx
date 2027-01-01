import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type SeasonStatus,
  YEAR_DAYS,
  daySpans,
  spanLength,
} from '@/lib/season-year';
import { CountUp } from './CountUp';
import styles from './Report.module.scss';
import { useDayWords } from './use-atlas';

const at = (day: number) => `${((day - 0.5) / YEAR_DAYS) * 100}%`;

/** The days a season has left, or takes to start, and where today stands in
 *  its year. */
export const SeasonCountdown = memo(function SeasonCountdown({
  label,
  inPlace,
  curve,
  status,
  today,
}: {
  label: string;
  /** "in Norway". */
  inPlace: string;
  curve: number[];
  status: SeasonStatus;
  today: number;
}) {
  const { t } = useTranslation('reports');
  const words = useDayWords();
  const spans = daySpans(curve);
  const longest = spans.reduce((a, b) =>
    spanLength(b) > spanLength(a) ? b : a
  );
  const middle = ((longest[0] + spanLength(longest) / 2 - 1) % YEAR_DAYS) + 1;
  // A season over New Year shows as its two ends.
  const pieces = spans.flatMap(([from, to]) =>
    from <= to
      ? [[from, to]]
      : [
          [from, YEAR_DAYS],
          [1, to],
        ]
  );
  return (
    <section className={styles.sand}>
      <p className={styles.label}>{label}</p>
      <p className={styles.number}>
        {status.kind === 'allYear' ? (
          <span className={styles.words2}>{t('season.countdown.allYear')}</span>
        ) : (
          <>
            <CountUp value={status.days} />
            <span className={styles.unit}>
              {t(
                status.kind === 'now'
                  ? 'season.countdown.left'
                  : 'season.countdown.toGo',
                { count: status.days }
              )}
            </span>
          </>
        )}
      </p>
      <div className={styles.rail} aria-hidden='true'>
        <span
          className={styles.railWindowLabel}
          // Kept on the rail when the season is at the year's ends.
          style={{
            left: at(Math.min(YEAR_DAYS - 25, Math.max(25, middle))),
          }}
        >
          {t('season.countdown.season')}
        </span>
        <span className={styles.railLine} />
        {pieces.map(([from, to]) => (
          <span
            key={from}
            className={styles.railWindow}
            style={{
              left: at(from - 0.5),
              width: `${((to - from + 1) / YEAR_DAYS) * 100}%`,
            }}
          />
        ))}
        <span className={styles.railDot} style={{ left: at(today) }} />
        <span className={styles.railEnd}>{words.month(0)}</span>
        <span className={styles.railEnd}>{words.month(11)}</span>
      </div>
      <p>
        {status.kind === 'allYear'
          ? t('season.countdown.allYearText', { inPlace })
          : t(
              status.kind === 'now'
                ? 'season.countdown.ends'
                : 'season.countdown.starts',
              {
                inPlace,
                date: words.dayLong(
                  status.kind === 'now' ? status.span[1] : status.span[0]
                ),
              }
            )}
      </p>
    </section>
  );
});
