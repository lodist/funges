import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { DialogTitle } from '@/components/ui/dialog';
import { ConditionsMeter, SeasonBar } from '@/components/SpeciesSignals';
import { SpotTerrain } from '@/components/SpotTerrain';
import { ZoomableImage } from '@/components/ZoomableImage';
import { getSpeciesById } from '@/data/species';
import { useSpotPhoto } from '@/hooks/use-spot-photo';
import { useSpotText } from '@/hooks/use-spot-text';
import { FORECAST_DAYS } from '@/lib/forecast';
import {
  CalendarRange,
  Leaf,
  Map,
  Navigation,
  Pencil,
  Plus,
  TrendingDown,
  TrendingUp,
} from '@/lib/icons';
import {
  backInMonth,
  monthInDate,
  seasonMonthSet,
  speciesSeasons,
} from '@/lib/seasons';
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

/** Where a spot stands today: the conditions when its species scores, else when
 *  its season comes back. Below 1 the map draws nothing either. */
function SpotOutlook({
  spot,
  forecast,
  online,
}: {
  spot: Spot;
  forecast: SpotForecast | undefined;
  online: boolean;
}) {
  const { t, i18n } = useTranslation('spots');
  const { t: tSpecies } = useTranslation('species');
  const species = spot.species?.id ? getSpeciesById(spot.species.id) : null;
  if (!species) return null;

  const score = scoreOf(species.id, forecast);
  const last = scoreOf(species.id, forecast, 'last');
  const south = spot.lat < 0;
  const seasons = speciesSeasons(species.season);
  const now = new Date();
  const inSeason = seasonMonthSet(seasons, south).has(now.getMonth());
  const back = backInMonth(seasons, now, south);
  const lastDay = new Date(now);
  lastDay.setDate(now.getDate() + FORECAST_DAYS - 1);
  const number = (value: number) =>
    value.toLocaleString(i18n.language, { maximumFractionDigits: 1 });

  return (
    <div className='flex flex-col gap-3'>
      {score !== null && score >= 1 ? (
        <div className='flex items-start justify-between gap-4'>
          <div className='flex min-w-0 flex-col gap-1.5'>
            {/* Offline it can be days old; the note on the page says so. */}
            {online ? (
              <span className='hidden text-xs text-muted-foreground @xl:block'>
                {t('card.today')}
              </span>
            ) : null}
            <ConditionsMeter score={Math.round(score * 10) / 10} />
          </div>
          {online && last !== null ? (
            <p className='hidden shrink-0 flex-col gap-1.5 @xl:flex text-xs text-muted-foreground'>
              {new Intl.DateTimeFormat(i18n.language, {
                weekday: 'short',
                day: 'numeric',
              }).format(lastDay)}
              <span className='flex items-center gap-1 text-sm font-medium text-foreground tabular-nums'>
                {last - score >= 0.5 ? (
                  <TrendingUp className='size-4 text-primary-text' />
                ) : score - last >= 0.5 ? (
                  <TrendingDown className='size-4 text-muted-foreground' />
                ) : null}
                {number(last)}
              </span>
            </p>
          ) : null}
        </div>
      ) : seasons.length > 0 ? (
        <p className='flex items-center gap-2 text-sm font-medium text-foreground @xl:text-base'>
          <CalendarRange className='size-4 shrink-0 text-primary-text' />
          {inSeason || back === null
            ? tSpecies('groups.now')
            : t('card.back', { month: monthInDate(back, i18n.language) })}
        </p>
      ) : null}
      {seasons.length > 0 ? (
        <div className='hidden @xl:block'>
          <SeasonBar seasons={seasons} south={south} />
        </div>
      ) : null}
    </div>
  );
}

/** A spot: its photo (the species', or the land around it, until it has one),
 *  its name and how it stands today. A low row on a phone and in a dialog, a
 *  plate with the name on the photo where the list, a container, has the room.
 *  The note stays in the form. */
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
  const listed = species?.id ? getSpeciesById(species.id) : undefined;
  const photo = useSpotPhoto(spot.photo);
  const image = listed ? getSpeciesImage(listed.id) : null;
  const Title = inDialog ? DialogTitle : 'h2';

  return (
    <article className='relative grid h-full grid-cols-[6.5rem_minmax(0,1fr)] grid-rows-[auto_1fr] @xl:grid-cols-1 @xl:grid-rows-[1fr_auto]'>
      {/* 16:9 at least (the ::before); a card with little to say gives the photo
          the row's spare height. */}
      <div className='relative col-start-1 row-start-1 row-end-3 bg-muted @xl:row-end-2 @xl:before:block @xl:before:aspect-video'>
        {photo ? (
          <ZoomableImage
            src={photo}
            className='absolute inset-0 size-full'
            zoomedClassName={WHOLE_PHOTO}
          />
        ) : photo === undefined ? null : image ? (
          <img
            src={image}
            alt=''
            className='absolute inset-0 size-full object-cover'
          />
        ) : (
          <SpotTerrain
            lat={spot.lat}
            lon={spot.lon}
            className='absolute inset-0'
          />
        )}
      </div>
      {/* The name beside the picture, on it where the card is a plate: the band's
          green rises behind it. A press beside the name still reaches the
          photo. */}
      <div
        className={cn(
          'col-start-2 row-start-1 min-w-0 p-3 pb-0 @xl:pointer-events-none @xl:relative @xl:col-start-1 @xl:self-end @xl:bg-linear-to-t @xl:from-happy-900 @xl:via-happy-900/75 @xl:to-transparent @xl:p-4 @xl:pt-14 @xl:[--ring:var(--happy-100)]',
          inDialog && 'pt-4 pr-18'
        )}
      >
        <Title className='font-display text-lg leading-tight font-semibold text-balance break-words hyphens-auto text-foreground @xl:text-xl @xl:text-happy-50'>
          {listed ? (
            <Link
              to={speciesPage(listed.id, i18n.language)}
              className='focus-ring pointer-events-auto rounded-sm font-semibold text-foreground hover:text-foreground hover:underline @xl:text-happy-50 @xl:hover:text-happy-50'
            >
              {speciesLabel(species)}
            </Link>
          ) : (
            speciesLabel(species)
          )}
        </Title>
        <p className='mt-0.5 text-sm text-muted-foreground @xl:text-happy-100'>
          {t('card.found', { date: dayLabel(spot.found) })}
        </p>
      </div>
      {/* In a dialog the corner belongs to the X. */}
      {inDialog ? null : (
        <Button
          variant='ghost'
          size='icon'
          onClick={onEdit}
          title={tCommon('common.edit')}
          aria-label={tCommon('common.edit')}
          // At the end of the row's icons; on a plate a disc on the photo, 36px
          // to the eye and 44px to a finger.
          className='absolute right-1 bottom-0.5 @xl:top-2.5 @xl:right-2.5 @xl:bottom-auto @xl:size-9 @xl:bg-band @xl:text-band-foreground @xl:[--ring:var(--happy-100)] @xl:before:absolute @xl:before:-inset-1 @xl:hover:bg-happy-700 @xl:hover:text-happy-50 @xl:dark:hover:bg-happy-700'
        >
          <Pencil />
        </Button>
      )}

      <div className='col-start-2 row-start-2 flex min-w-0 flex-col gap-1 p-3 pt-1.5 pb-0.5 @xl:col-start-1 @xl:gap-3 @xl:p-4 @xl:pb-2'>
        <SpotOutlook spot={spot} forecast={forecast} online={online} />
        {species ? null : (
          <div className='hidden flex-col items-start gap-3 @xl:flex'>
            <p className='font-medium text-foreground'>{t('form.species')}</p>
            <Button variant='outline' onClick={onEdit}>
              <Plus />
              {t('form.addSpecies')}
            </Button>
          </div>
        )}
        <div className='-mx-2 mt-auto flex flex-wrap *:gap-1.5 *:min-w-11 *:has-[>svg]:px-2'>
          {onShow ? (
            <Button variant='ghost' onClick={onShow}>
              <Map />
              <span className='sr-only @xl:not-sr-only'>
                {t('card.showOnMap')}
              </span>
            </Button>
          ) : null}
          {/* Opens Google Maps, which needs a connection. */}
          {online ? (
            <Button variant='ghost' asChild>
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${spot.lat},${spot.lon}`}
                target='_blank'
                rel='noopener noreferrer'
              >
                <Navigation />
                <span className={cn(!inDialog && 'sr-only @xl:not-sr-only')}>
                  {tMap('featureInfo.getDirections')}
                </span>
              </a>
            </Button>
          ) : null}
          {inDialog ? (
            <Button variant='ghost' onClick={onEdit}>
              <Pencil />
              {tCommon('common.edit')}
            </Button>
          ) : null}
        </div>
      </div>
    </article>
  );
}
