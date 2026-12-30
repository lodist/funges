import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { DialogTitle } from '@/components/ui/dialog';
import { ZoomableImage } from '@/components/ZoomableImage';
import { getSpeciesById } from '@/data/species';
import { useSpotPhoto } from '@/hooks/use-spot-photo';
import { useSpotText } from '@/hooks/use-spot-text';
import { Leaf, Map, Navigation, Pencil } from '@/lib/icons';
import { getScoreColor } from '@/lib/scoreColor';
import { speciesPage } from '@/lib/seo-pages';
import { scoreOf, type SpotForecast } from '@/lib/spot-scores';
import type { Spot, SpotSpecies } from '@/lib/spots';
import { cn, getSpeciesImage } from '@/lib/utils';

/** As large as the screen allows, in the shape it was taken. */
const WHOLE_PHOTO = 'size-auto max-h-[100cqh] max-w-[100cqw]';

/** The photo of a listed species, a leaf for anything else. Decorative: the
 *  name stands beside it. */
export function SpeciesPicture({
  species,
  className,
}: {
  species: SpotSpecies | null;
  className: string;
}) {
  const id = species?.id && getSpeciesById(species.id) ? species.id : null;
  const image = id ? getSpeciesImage(id) : null;
  return (
    <span
      className={cn(
        'relative grid shrink-0 place-items-center overflow-hidden bg-secondary',
        className
      )}
    >
      {image ? (
        <img
          src={image}
          alt=''
          className='absolute inset-0 size-full object-cover'
        />
      ) : (
        <Leaf className='size-7 text-secondary-foreground' />
      )}
    </span>
  );
}

/** A spot: what grows there, when it was found and today's score. */
export function SpotCard({
  spot,
  forecast,
  online,
  inDialog = false,
  onEdit,
  onShow,
}: {
  spot: Spot;
  forecast: SpotForecast | undefined;
  online: boolean;
  /** The card is all a dialog holds: its name is the dialog's title, and the
   *  corner belongs to the X. */
  inDialog?: boolean;
  onEdit: () => void;
  /** Left out where the spot is already on screen, on the map. */
  onShow?: () => void;
}) {
  const { t, i18n } = useTranslation('spots');
  const { t: tMap } = useTranslation('map');
  const { t: tCommon } = useTranslation('common');
  const { dayLabel, speciesLabel } = useSpotText();
  const { species } = spot;
  const photo = useSpotPhoto(spot.photo);
  const score = scoreOf(species?.id, forecast);
  const Title = inDialog ? DialogTitle : 'h2';

  return (
    <>
      <div className='flex items-center gap-4'>
        {/* In the list their own photo stands in for the species'; on the map
            it has room of its own below. */}
        {photo && !inDialog ? (
          <ZoomableImage
            src={photo}
            className='size-20 self-start rounded-xl bg-secondary'
            zoomedClassName={WHOLE_PHOTO}
          />
        ) : (
          <SpeciesPicture
            species={species}
            className='size-20 self-start rounded-xl'
          />
        )}
        <div
          className={cn(
            'flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4',
            inDialog && 'pr-10'
          )}
        >
          <div className='min-w-0'>
            <Title className='font-display text-lg leading-snug font-semibold break-words text-foreground'>
              {species?.id && getSpeciesById(species.id) ? (
                <Link
                  to={speciesPage(species.id, i18n.language)}
                  className='font-semibold text-foreground hover:underline'
                >
                  {speciesLabel(species)}
                </Link>
              ) : (
                speciesLabel(species)
              )}
            </Title>
            <p className='text-sm text-muted-foreground'>
              {t('card.found', { date: dayLabel(spot.found) })}
            </p>
          </div>
          {score !== null ? (
            <p className='flex shrink-0 items-baseline gap-1.5 text-sm text-muted-foreground'>
              <span
                aria-hidden
                className='size-2.5 rounded-full'
                style={{ backgroundColor: getScoreColor(score) }}
              />
              <span>
                <span className='text-xl leading-tight font-bold text-foreground tabular-nums'>
                  {score.toLocaleString(i18n.language, {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  })}
                </span>
                {'/10'}
              </span>
              {/* Offline it can be days old; the note below the score says so. */}
              {online ? <span>{t('card.today')}</span> : null}
            </p>
          ) : null}
        </div>
      </div>

      {photo && inDialog ? (
        <ZoomableImage
          src={photo}
          className='aspect-[3/2] w-full rounded-xl bg-secondary'
          zoomedClassName={WHOLE_PHOTO}
        />
      ) : null}
      {spot.note ? (
        <p className='rounded-xl bg-muted px-4 py-3 text-sm break-words whitespace-pre-line text-foreground'>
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
