import { Link } from '@tanstack/react-router';
import { Trans, useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { CHANCE, formatDay, timesInTen, useScorecard } from '@/lib/scorecard';

/** How often the forecast picked the find's spot or day, on a track with a
 *  tick at a coin toss: the sheet's strip, read as a meter. */
export function HitBar({
  share,
  className,
}: {
  share: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden='true'
      className={cn('relative block h-2 rounded-full bg-muted', className)}
    >
      <span
        className='absolute inset-y-0 left-0 rounded-full bg-primary-text'
        style={{ width: `${share * 100}%` }}
      />
      <span
        className='absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-foreground'
        style={{ left: `${CHANCE * 100}%` }}
      />
    </span>
  );
}

function HowWeCheck({ label }: { label: string }) {
  return (
    <Link
      to='/data/forecast-test'
      className='focus-ring font-medium whitespace-nowrap text-primary-text underline underline-offset-2'
    >
      {label}
    </Link>
  );
}

/** One species' result under its conditions on the species sheet: all
 *  regions together, since one region alone rarely has enough finds. */
export function ScorecardLine({ speciesId }: { speciesId: string }) {
  const { t, i18n } = useTranslation(['species', 'common']);
  const card = useScorecard();
  const place = card?.place;
  const tally = place?.all?.species[speciesId];
  const season = card?.season?.species[speciesId];
  if (!place || !tally) return null;

  // The sheet's own pattern: a micro label over a strip, like "Today" over
  // the meter and "Season" over the months.
  return (
    <div className='flex flex-col gap-2'>
      <p className='type-micro text-muted-foreground'>
        {t('sheet.testedLabel', {
          since: formatDay(place.since, i18n.language, 'short'),
        })}
      </p>
      <HitBar share={tally.place} />
      <p className='text-sm text-muted-foreground'>
        <Trans
          t={t}
          i18nKey='sheet.tested'
          values={{
            times: timesInTen(tally.place),
            finds: tally.finds.toLocaleString(i18n.language),
          }}
          components={{ strong: <strong className='text-foreground' /> }}
        />{' '}
        {season ? (
          <>
            <Trans
              t={t}
              i18nKey='sheet.season'
              values={{
                times: timesInTen(season.auc),
                year: card?.season?.until.slice(0, 4),
              }}
              components={{ strong: <strong className='text-foreground' /> }}
            />{' '}
          </>
        ) : null}
        <HowWeCheck label={t('sheet.howWeCheck')} />
      </p>
    </div>
  );
}

/** A season atlas place's own result: how often the forecast rated the spot
 *  of a mushroom found there higher than other mushroom spots that day. Only
 *  places with enough finds have one. */
export function PlaceScorecardLine({
  placeId,
  placeName,
}: {
  placeId: string;
  placeName: string;
}) {
  const { t, i18n } = useTranslation('common');
  const card = useScorecard();
  const place = card?.place;
  const tally = place?.places?.[placeId];
  if (!place || !tally) return null;

  return (
    <div className='flex flex-col gap-2'>
      <p className='type-micro text-muted-foreground'>
        {t('data.atlas.testedLabel', {
          place: placeName,
          since: formatDay(place.since, i18n.language, 'short'),
        })}
      </p>
      <HitBar share={tally.place} />
      <p className='text-sm text-muted-foreground'>
        <Trans
          t={t}
          i18nKey='data.atlas.tested'
          values={{
            times: timesInTen(tally.place),
            finds: tally.finds.toLocaleString(i18n.language),
          }}
          components={{ strong: <strong className='text-foreground' /> }}
        />{' '}
        <HowWeCheck label={t('data.scorecard.howTitle')} />
      </p>
    </div>
  );
}
