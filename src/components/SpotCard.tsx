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
import { BAND_BUTTON_CLASS } from '@/lib/band-surface';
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
    <div className='flex flex-col gap-4'>
      {score !== null && score >= 1 ? (
        <div className='flex items-start justify-between gap-4'>
          <div className='flex min-w-0 flex-col gap-1.5'>
            {/* Offline it can be days old; the note on the page says so. */}
            {online ? (
              <span className='text-xs text-muted-foreground'>
                {t('card.today')}
              </span>
            ) : null}
            <ConditionsMeter score={Math.round(score * 10) / 10} />
          </div>
          {online && last !== null ? (
            <p className='flex shrink-0 flex-col gap-1.5 text-xs text-muted-foreground'>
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
        <p className='flex items-center gap-2 font-medium text-foreground'>
          <CalendarRange className='size-4 shrink-0 text-primary-text' />
          {inSeason || back === null
            ? tSpecies('groups.now')
            : t('card.back', { month: monthInDate(back, i18n.language) })}
        </p>
      ) : null}
      {seasons.length > 0 ? (
        <SeasonBar seasons={seasons} south={south} />
      ) : null}
    </div>
  );
}

/** A spot as a plate: its photo with the name on it (the species' photo, or the
 *  land around it, until it has one), how it stands today, the note. */
export function SpotCard({
  spot,
  forecast,
  online,
  inDialog = false,
  lead = false,
  onEdit,
  onShow,
}: {
  spot: Spot;
  forecast: SpotForecast | undefined;
  online: boolean;
  /** The card is all a dialog holds: its name is the dialog's title, and the
   *  corner belongs to the X. */
  inDialog?: boolean;
  /** The first of the list: photo and text side by side where the list (a
   *  container) has the room. */
  lead?: boolean;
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
    <article
      className={cn(
        'flex h-full flex-col',
        lead && '@3xl:min-h-104 @3xl:flex-row'
      )}
    >
      <div
        className={cn(
          'relative aspect-[4/3] shrink-0 bg-muted',
          lead && '@2xl:aspect-[2/1] @3xl:aspect-auto @3xl:w-7/12'
        )}
      >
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
        {/* In a dialog the corner belongs to the X. */}
        {inDialog ? null : (
          <Button
            size='icon'
            onClick={onEdit}
            title={tCommon('common.edit')}
            aria-label={tCommon('common.edit')}
            className={cn(BAND_BUTTON_CLASS, 'absolute top-4 right-4')}
          >
            <Pencil />
          </Button>
        )}
        {/* The name on the picture: the band's green rises behind it. A press
            beside the name still reaches the photo. */}
        <div className='pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-happy-900 via-happy-900/75 to-transparent p-5 pt-20 text-happy-50 [--ring:var(--happy-100)] sm:p-6 sm:pt-24'>
          <Title
            className={cn(
              'font-display text-2xl leading-tight font-semibold text-balance break-words hyphens-auto text-happy-50',
              lead
                ? '@2xl:text-4xl @4xl:text-5xl @4xl:leading-[1.05]'
                : '@4xl:text-3xl'
            )}
          >
            {listed ? (
              <Link
                to={speciesPage(listed.id, i18n.language)}
                className='focus-ring pointer-events-auto rounded-sm font-semibold text-happy-50 hover:text-happy-50 hover:underline'
              >
                {speciesLabel(species)}
              </Link>
            ) : (
              speciesLabel(species)
            )}
          </Title>
          <p className='mt-1 text-sm text-happy-100'>
            {t('card.found', { date: dayLabel(spot.found) })}
          </p>
        </div>
      </div>

      <div className='flex min-w-0 flex-1 flex-col gap-5 p-5 sm:p-6'>
        <SpotOutlook spot={spot} forecast={forecast} online={online} />
        {species ? null : (
          <div className='flex flex-col items-start gap-3'>
            <p className='font-medium text-foreground'>{t('form.species')}</p>
            <Button variant='outline' onClick={onEdit}>
              <Plus />
              {t('form.addSpecies')}
            </Button>
          </div>
        )}
        {spot.note ? (
          <p
            className={cn(
              'font-display text-lg leading-snug break-words whitespace-pre-line text-foreground',
              lead && '@4xl:text-2xl @4xl:leading-snug'
            )}
          >
            {spot.note}
          </p>
        ) : null}

        <div className='mt-auto flex flex-wrap gap-2'>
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
