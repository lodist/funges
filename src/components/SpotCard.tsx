import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { getSpeciesById } from '@/data/species';
import { useSpotText } from '@/hooks/use-spot-text';
import { Leaf, Map, Navigation, Pencil } from '@/lib/icons';
import { getScoreColor } from '@/lib/scoreColor';
import { speciesPage } from '@/lib/seo-pages';
import { scoreOf, type SpotForecast } from '@/lib/spot-scores';
import type { Spot } from '@/lib/spots';
import { getSpeciesImage } from '@/lib/utils';

/** A spot: what grows there, when it was last found and today's score. */
export function SpotCard({
  spot,
  forecast,
  online,
  onEdit,
  onShow,
}: {
  spot: Spot;
  forecast: SpotForecast | undefined;
  online: boolean;
  onEdit: () => void;
  /** Left out where the spot is already on screen, on the map. */
  onShow?: () => void;
}) {
  const { t, i18n } = useTranslation('spots');
  const { t: tMap } = useTranslation('map');
  const { t: tCommon } = useTranslation('common');
  const { dayLabel, speciesLabel } = useSpotText();

  return (
    <>
      {spot.species.length ? (
        <ul className='flex flex-col gap-3'>
          {spot.species.map(entry => {
            const image = entry.id ? getSpeciesImage(entry.id) : null;
            const score = scoreOf(entry.id, forecast);
            return (
              <li
                key={entry.id ?? `own:${entry.name}`}
                className='flex items-center gap-3'
              >
                {image ? (
                  <img
                    src={image}
                    alt=''
                    className='size-12 shrink-0 rounded-lg bg-secondary object-cover'
                  />
                ) : (
                  <span className='grid size-12 shrink-0 place-items-center rounded-lg bg-secondary'>
                    <Leaf className='size-5 text-secondary-foreground' />
                  </span>
                )}
                <div className='min-w-0 flex-1'>
                  <p className='text-sm font-semibold break-words text-foreground sm:text-base'>
                    {entry.id && getSpeciesById(entry.id) ? (
                      <Link
                        to={speciesPage(entry.id, i18n.language)}
                        className='text-foreground hover:underline'
                      >
                        {speciesLabel(entry)}
                      </Link>
                    ) : (
                      speciesLabel(entry)
                    )}
                  </p>
                  {entry.found.length ? (
                    <p className='text-xs text-muted-foreground sm:text-sm'>
                      {t('card.lastFound', { date: dayLabel(entry.found[0]) })}
                    </p>
                  ) : null}
                </div>
                {score !== null ? (
                  <div className='shrink-0 text-right'>
                    <p className='flex items-center justify-end gap-1.5'>
                      <span
                        aria-hidden
                        className='size-2.5 rounded-full'
                        style={{ backgroundColor: getScoreColor(score) }}
                      />
                      <span className='text-xl leading-tight font-bold text-foreground tabular-nums'>
                        {score.toLocaleString(i18n.language, {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}
                        <span className='text-sm font-medium text-muted-foreground'>
                          {'/10'}
                        </span>
                      </span>
                    </p>
                    <p className='text-xs text-muted-foreground'>
                      {t('card.today')}
                    </p>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className='text-sm text-muted-foreground'>{t('card.unknown')}</p>
      )}

      {spot.note ? (
        <p className='text-sm break-words whitespace-pre-line text-foreground'>
          {spot.note}
        </p>
      ) : null}

      <div className='flex flex-wrap gap-2'>
        {onShow ? (
          <Button variant='outline' onClick={onShow}>
            <Map />
            {t('card.showOnMap')}
          </Button>
        ) : null}
        {/* Opens Google Maps, which needs a connection. */}
        {online ? (
          <Button variant='outline' asChild>
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${spot.lat},${spot.lon}`}
              target='_blank'
              rel='noopener noreferrer'
            >
              <Navigation />
              {tMap('featureInfo.getDirections')}
            </a>
          </Button>
        ) : null}
        <Button variant='ghost' onClick={onEdit}>
          <Pencil />
          {tCommon('common.edit')}
        </Button>
      </div>
    </>
  );
}
