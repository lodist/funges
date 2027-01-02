import { useTranslation } from 'react-i18next';
import type { ToxicSeverity } from '@/data/toxic-species';
import { AlertTriangle } from '@/lib/icons';
import { useSeasonLabel } from '@/hooks/use-season-label';
import { inWindow } from '@/lib/season-atlas';
import type { SpeciesSeason } from '@/lib/species-season';
import { cn } from '@/lib/utils';
import { getConfidence } from '@/lib/worth-foraging-now';

interface ConditionsMeterProps {
  /** Today's score, 0–10. */
  score: number;
  /** `band` on the deep-green field, `paper` on a card. */
  tone?: 'band' | 'paper';
  /** Shorter pills and the number alone; the conditions word stays for
   *  screen readers. */
  compact?: boolean;
}

/** Ten steps of one green: the score as depth, never as a new hue. */
export function ConditionsMeter({
  score,
  tone = 'paper',
  compact = false,
}: ConditionsMeterProps) {
  const { t, i18n } = useTranslation('common');
  const band = tone === 'band';
  const filled = Math.round(score);
  const label = t(`worthForagingNow.conditions.${getConfidence(score)}`);

  // A span, not a div: tiles that open a sheet are buttons, and a button
  // may only hold phrasing content.
  return (
    <span
      className={cn(
        'flex items-center',
        compact ? 'gap-2' : 'flex-wrap gap-x-3 gap-y-1.5'
      )}
    >
      <span
        aria-hidden='true'
        className={cn(
          'flex shrink-0',
          compact ? 'w-24 gap-0.5' : 'w-36 gap-1 sm:w-44'
        )}
      >
        {Array.from({ length: 10 }, (_, step) => (
          <span
            key={step}
            className={cn(
              'flex-1 rounded-full',
              compact ? 'h-1.5' : 'h-2',
              step < filled
                ? band
                  ? 'bg-happy-500'
                  : 'bg-primary-text'
                : band
                  ? // The band is happy-900 in both themes, so its wash is too.
                    'bg-happy-50/15 dark:bg-happy-50/15'
                  : 'bg-muted'
            )}
          />
        ))}
      </span>
      <span
        className={cn(
          'min-w-0 font-medium',
          compact ? 'text-xs' : 'text-sm',
          band ? 'text-happy-50' : 'text-foreground'
        )}
      >
        <span className={compact ? 'sr-only' : undefined}>
          {label}
          {' · '}
        </span>
        <span className='tabular-nums'>
          {score.toLocaleString(i18n.language)}
        </span>
      </span>
    </span>
  );
}

/** How widely a species is out in a region, from the share of its areas: what
 *  stands in for the meter until the reader shares a location. */
export function SpreadNote({
  share,
  tone = 'paper',
}: {
  share: number;
  tone?: 'band' | 'paper';
}) {
  const { t } = useTranslation('species');
  return (
    <span
      className={cn(
        'block text-xs font-medium',
        tone === 'band' ? 'text-happy-100' : 'text-foreground'
      )}
    >
      {t(share >= 1 / 3 ? 'spread.many' : 'spread.some')}
    </span>
  );
}

/** The year in twelve steps, the months in season filled and this one outlined.
 *  Where its best months are known, the others in season are paler and a line
 *  names the best. The bar is drawn for the eye; the months are said in words. */
export function SeasonBar({
  season,
  tone = 'paper',
}: {
  season: SpeciesSeason;
  /** `sand` on the data reports' sand, the same in both themes. */
  tone?: 'paper' | 'sand';
}) {
  const sand = tone === 'sand';
  // A namespace that exists: without one the hook waits, and unmounts the map.
  const { t, i18n } = useTranslation('common');
  const label = useSeasonLabel();
  const thisMonth = new Date().getMonth();
  const letter = new Intl.DateTimeFormat(i18n.language, { month: 'narrow' });
  const { best } = season;
  const name = new Intl.DateTimeFormat(i18n.language, { month: 'long' });
  const bestMonths =
    best &&
    new Intl.ListFormat(i18n.language).format(
      Array.from({ length: 12 }, (_, i) => (best[0] + i) % 12)
        .filter(month => inWindow(best, month))
        .map(month => name.format(new Date(2026, month, 1)))
    );
  return (
    <>
      <ol aria-hidden='true' className='grid grid-cols-12 gap-1'>
        {Array.from({ length: 12 }, (_, month) => (
          <li key={month} className='flex flex-col items-center gap-1.5'>
            <span
              className={cn(
                'h-2 w-full rounded-full',
                sand && 'h-4',
                season.windows.some(window => inWindow(window, month))
                  ? sand
                    ? 'bg-band'
                    : 'bg-primary-text'
                  : sand
                    ? 'bg-band/15'
                    : 'bg-muted',
                best &&
                  !inWindow(best, month) &&
                  season.windows.some(window => inWindow(window, month)) &&
                  (sand ? 'bg-band/50' : 'bg-primary-text/50'),
                month === thisMonth && 'outline-2 outline-offset-2',
                month === thisMonth &&
                  (sand ? 'outline-happy-900' : 'outline-foreground')
              )}
            />
            <span
              className={cn(
                'text-xs',
                month === thisMonth && 'font-semibold',
                sand
                  ? 'text-happy-900'
                  : month === thisMonth
                    ? 'text-foreground'
                    : 'text-muted-foreground'
              )}
            >
              {letter.format(new Date(2026, month, 1))}
            </span>
          </li>
        ))}
      </ol>
      <p className='sr-only'>{label(season)}</p>
      {bestMonths ? (
        <p
          className={cn(
            'mt-3 text-sm',
            sand ? 'text-happy-900' : 'text-foreground'
          )}
        >
          {t('data.bestMonths', { months: bestMonths })}
        </p>
      ) : null}
    </>
  );
}

interface LookalikeTagProps {
  scientificName: string;
  severity: Extract<ToxicSeverity, 'lethal' | 'toxic'>;
  className?: string;
}

/** A compact tile's look-alike warning, in the Identify page's notice colours.
 *  It names the species: a severity alone tells the reader nothing to check. */
export function LookalikeTag({
  scientificName,
  severity,
  className,
}: LookalikeTagProps) {
  const { t } = useTranslation('common');
  return (
    <span
      className={cn(
        'flex items-start gap-1.5 rounded-lg bg-status-warning-background px-2 py-1.5 text-xs text-status-warning-text ring-1 ring-status-warning-border/60',
        className
      )}
    >
      <AlertTriangle className='mt-px size-3 shrink-0' />
      <span>
        <span className='font-semibold'>
          {t(`worthForagingNow.lookalikeBadge.${severity}`)}
        </span>{' '}
        <i>{scientificName}</i>
      </span>
    </span>
  );
}
