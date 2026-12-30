import { lazy, Suspense, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import SEO from '@/components/SEO';
import { SpotCard } from '@/components/SpotCard';
import { SpotDialog, type SpotTarget } from '@/components/SpotDialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { usePWA } from '@/hooks/use-pwa';
import { useSpotScores } from '@/hooks/use-spot-scores';
import { useSpotText } from '@/hooks/use-spot-text';
import { BAND_OUTLINE_CLASS, BAND_SURFACE_CLASS } from '@/lib/band-surface';
import { heroPhoto } from '@/lib/hero-photos';
import { Download, Lock, Map, MapPin, Upload } from '@/lib/icons';
import { isAppleMobileDevice } from '@/lib/platform';
import { spotKind } from '@/lib/spot-kinds';
import { scoreOf } from '@/lib/spot-scores';
import {
  importSpots,
  localDay,
  spotsFromFile,
  spotsToFile,
  SpotsNotSavedError,
  useSpots,
  type Spot,
} from '@/lib/spots';
import { cn } from '@/lib/utils';
import { useMapStore } from '@/store/mapStore';

// The map's code comes after the page's words.
const SpotsMap = lazy(() => import('@/components/SpotsMap'));

const SPOT_ZOOM = 12;

/** Hand the file over: iPhones share it (an app on their Home Screen cannot
 *  download), everything else downloads it. False when an iPhone wants another
 *  tap first: gathering the photos took longer than a tap counts there. Rejects
 *  when it cannot be shared. */
async function giveFile(file: File): Promise<boolean> {
  if (isAppleMobileDevice() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      const { name } = error as Error;
      if (name === 'NotAllowedError') return false;
      // The visitor closed the share sheet: nothing to say.
      if (name !== 'AbortError') throw error;
    }
    return true;
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

export default function SpotsPage() {
  const { t } = useTranslation('spots');
  const { t: tCommon } = useTranslation('common');
  const navigate = useNavigate();
  const { isOnline, isInstalled } = usePWA();
  const {
    setCenter,
    setZoom,
    setShowUserLocation,
    setSpotsVisible,
    setSpotKindVisible,
  } = useMapStore();
  const spots = useSpots();
  const { spotLabel } = useSpotText();
  const forecasts = useSpotScores(spots);
  const [target, setTarget] = useState<SpotTarget | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: true } | null>(
    null
  );
  const [withPhotos, setWithPhotos] = useState(true);
  /** The spot the visitor is on, in the list or on the map. */
  const [activeId, setActiveId] = useState<string | null>(null);
  const [noMap, setNoMap] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Made of these spots, but waiting for the tap that shares it. */
  const ready = useRef<{ spots: Spot[]; file: File; missing: number } | null>(
    null
  );
  const fileInput = useRef<HTMLInputElement>(null);

  const scoreToday = (spot: Spot) =>
    scoreOf(spot.species?.id, forecasts?.get(spot.id)) ?? -1;
  // The best place to go today first; without scores the newest stays first.
  const sorted = forecasts
    ? [...spots].sort((a, b) => scoreToday(b) - scoreToday(a))
    : spots;
  const anyScore = spots.some(spot => scoreToday(spot) >= 1);

  /** From a photo on the map to its card. */
  const find = (id: string) => {
    setActiveId(id);
    const card = document.getElementById(`spot-${id}`);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
      block: 'center',
    });
  };

  // Through the store, not the map's address: a spot's place must not end up
  // in a URL, which the browser's history and a server's logs would keep.
  const show = (spot: Spot) => {
    setCenter([spot.lon, spot.lat]);
    setZoom(SPOT_ZOOM);
    // A map that follows the visitor would go to them instead.
    setShowUserLocation(false);
    setSpotsVisible(true);
    setSpotKindVisible(spotKind(spot.species), true);
    void navigate({ to: '/map' });
  };

  const save = async () => {
    setMessage(null);
    setBusy(true);
    try {
      if (ready.current?.spots !== spots) {
        const { content, missing } = await spotsToFile(
          spots,
          spotLabel,
          withPhotos
        );
        const file = new File([content], `funges-spots-${localDay()}.json`, {
          type: 'application/json',
        });
        ready.current = { spots, file, missing };
      }
      const { file, missing } = ready.current;
      if (await giveFile(file)) {
        ready.current = null;
        if (missing)
          setMessage({
            text: t('backup.photosMissing', { count: missing }),
            bad: true,
          });
      } else setMessage({ text: t('backup.ready') });
    } catch {
      ready.current = null;
      setMessage({ text: t('backup.failed'), bad: true });
    }
    setBusy(false);
  };

  const load = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // the same file can be picked again
    if (!file) return;
    setBusy(true);
    try {
      const count = await importSpots(spotsFromFile(await file.text()));
      setMessage({
        text: count ? t('backup.loaded', { count }) : t('backup.nothingNew'),
      });
    } catch (error) {
      setMessage({
        text: t(
          error instanceof SpotsNotSavedError
            ? 'form.notSaved'
            : 'backup.badFile'
        ),
        bad: true,
      });
    }
    setBusy(false);
  };

  return (
    <>
      <SEO
        title={t('title')}
        description={t('description')}
        canonicalUrl={`${import.meta.env.BASE_URL}spots`}
      />
      <div className='container mx-auto max-w-6xl px-4 py-8'>
        {/* The scene: the words on the band, the visitor's own map beside or
            below them, a photograph while there is nothing to put on it. */}
        <header
          className={cn(
            BAND_SURFACE_CLASS,
            '@container relative overflow-hidden rounded-card elevation-raised'
          )}
        >
          <div className='flex flex-col @3xl:min-h-64'>
            <div className='pointer-events-none relative z-10 flex flex-col items-start gap-3 p-4 *:pointer-events-auto @3xl:my-auto @3xl:gap-4 @3xl:w-100 @3xl:py-6 @3xl:pr-0 @3xl:pl-8'>
              <h1 className='text-2xl leading-none font-semibold tracking-tight text-balance break-words hyphens-auto text-happy-50 @3xl:text-5xl'>
                {t('title')}
              </h1>
              {spots.length === 0 ? (
                <p className='leading-relaxed text-happy-50'>
                  {t('empty.text')}
                </p>
              ) : null}
              {/* On a phone the backup section below says it once there are spots. */}
              <p
                className={cn(
                  'flex items-start gap-2 text-sm text-happy-100',
                  spots.length > 0 && 'hidden @3xl:flex'
                )}
              >
                <Lock className='mt-0.5 size-4 shrink-0' />
                {t('lead')}
              </p>
              <div className='flex flex-wrap gap-3'>
                <Button onClick={() => setTarget({ here: true })}>
                  <MapPin />
                  {t('saveHere')}
                </Button>
                {spots.length === 0 ? (
                  <Button
                    variant='outline'
                    asChild
                    className={BAND_OUTLINE_CLASS}
                  >
                    <Link to='/map'>
                      <Map />
                      {t('openMap')}
                    </Link>
                  </Button>
                ) : null}
              </div>
            </div>
            <div className='relative h-32 @3xl:absolute @3xl:inset-0 @3xl:h-auto'>
              {spots.length > 0 && !noMap ? (
                <Suspense>
                  <SpotsMap
                    spots={sorted}
                    activeId={activeId}
                    onPick={find}
                    onFail={() => setNoMap(true)}
                  />
                </Suspense>
              ) : (
                <img
                  src={`${import.meta.env.BASE_URL}${heroPhoto('terra')}`}
                  alt=''
                  className='absolute inset-0 size-full object-cover @3xl:left-auto @3xl:w-[calc(100%-27rem)]'
                />
              )}
            </div>
          </div>
        </header>

        {/* By the room beside the sidebar, not the screen's width. */}
        <div className='@container mt-6'>
          {spots.length === 0 ? null : forecasts === null ? (
            <SkeletonGroup
              label={tCommon('common.loading')}
              className='grid gap-3 @xl:grid-cols-2 @xl:gap-4 @4xl:grid-cols-3'
            >
              {spots.slice(0, 6).map(spot => (
                <Skeleton
                  key={spot.id}
                  className='h-32 rounded-card @xl:h-84'
                />
              ))}
            </SkeletonGroup>
          ) : (
            <>
              <ul className='grid gap-3 @xl:grid-cols-2 @xl:gap-4 @4xl:grid-cols-3'>
                {sorted.map(spot => (
                  <li
                    key={spot.id}
                    id={`spot-${spot.id}`}
                    tabIndex={-1}
                    onPointerEnter={event =>
                      event.pointerType === 'mouse' && setActiveId(spot.id)
                    }
                    onPointerLeave={() => setActiveId(null)}
                    className='focus-ring min-w-0 overflow-hidden rounded-card bg-card elevation-raised'
                  >
                    <SpotCard
                      spot={spot}
                      forecast={forecasts.get(spot.id)}
                      online={isOnline}
                      onEdit={() => setTarget({ spot })}
                      onShow={() => show(spot)}
                    />
                  </li>
                ))}
              </ul>
              {anyScore ? (
                <p className='mt-4 text-sm text-muted-foreground'>
                  {t(isOnline ? 'scoreNote' : 'scoreNoteOffline')}
                </p>
              ) : null}
            </>
          )}
        </div>

        <section
          aria-labelledby='spots-backup'
          className='mt-6 rounded-card bg-card p-6 elevation-raised sm:p-8'
        >
          <h2
            id='spots-backup'
            className='text-xl font-semibold text-foreground'
          >
            {t('backup.title')}
          </h2>
          <p className='mt-2 text-muted-foreground'>{t('backup.text')}</p>
          {isAppleMobileDevice() && !isInstalled ? (
            <p className='mt-3 rounded-lg bg-status-warning-background px-3 py-2 text-sm text-status-warning-text'>
              {t('backup.safari')}
            </p>
          ) : null}
          {spots.some(spot => spot.photo) ? (
            <Label className='mt-3 flex min-h-11 items-center gap-3'>
              <Checkbox
                checked={withPhotos}
                onCheckedChange={checked => {
                  setWithPhotos(checked === true);
                  ready.current = null;
                }}
              />
              {t('backup.withPhotos')}
            </Label>
          ) : null}
          <div className='mt-4 flex flex-wrap gap-3'>
            <Button
              variant='outline'
              disabled={spots.length === 0 || busy}
              onClick={() => void save()}
            >
              <Download />
              {t('backup.save')}
            </Button>
            <Button
              variant='outline'
              disabled={busy}
              onClick={() => fileInput.current?.click()}
            >
              <Upload />
              {t('backup.load')}
            </Button>
            <input
              ref={fileInput}
              type='file'
              accept='application/json,.json,.geojson'
              className='hidden'
              aria-label={t('backup.load')}
              onChange={event => void load(event)}
            />
          </div>
          <p
            role='status'
            className={
              message?.bad
                ? 'mt-3 text-sm text-destructive-text'
                : 'mt-3 text-sm text-foreground empty:mt-0'
            }
          >
            {message?.text}
          </p>
        </section>
      </div>
      <SpotDialog target={target} onClose={() => setTarget(null)} />
    </>
  );
}
