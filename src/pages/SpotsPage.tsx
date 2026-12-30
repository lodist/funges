import { useRef, useState, type ChangeEvent } from 'react';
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
import { Download, Map, MapPin, Upload } from '@/lib/icons';
import { isAppleMobileDevice } from '@/lib/platform';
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
import { useMapStore } from '@/store/mapStore';

const SPOT_ZOOM = 12;

/** Hand the file over: iPhones share it (an app on their Home Screen cannot
 *  download), everything else downloads it. False when an iPhone wants another
 *  tap first: gathering the photos took longer than a tap counts there. */
async function giveFile(file: File): Promise<boolean> {
  if (isAppleMobileDevice() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      // Also rejects when the visitor closes the share sheet: nothing to say.
      return (error as Error).name !== 'NotAllowedError';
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
  const { setCenter, setZoom, setSpotsVisible } = useMapStore();
  const spots = useSpots();
  const { spotLabel } = useSpotText();
  const forecasts = useSpotScores(spots);
  const [target, setTarget] = useState<SpotTarget | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: true } | null>(
    null
  );
  const [withPhotos, setWithPhotos] = useState(true);
  const [busy, setBusy] = useState(false);
  /** Made of these spots, but waiting for the tap that shares it. */
  const ready = useRef<{ spots: Spot[]; file: File } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const scoreToday = (spot: Spot) =>
    scoreOf(spot.species?.id, forecasts?.get(spot.id)) ?? -1;
  // The best place to go today first; without scores the newest stays first.
  const sorted = forecasts
    ? [...spots].sort((a, b) => scoreToday(b) - scoreToday(a))
    : spots;
  const anyScore = spots.some(spot => scoreToday(spot) >= 0);

  // Through the store, not the map's address: a spot's place must not end up
  // in a URL, which the browser's history and a server's logs would keep.
  const show = (spot: Spot) => {
    setCenter([spot.lon, spot.lat]);
    setZoom(SPOT_ZOOM);
    setSpotsVisible(true);
    void navigate({ to: '/map' });
  };

  const save = async () => {
    setMessage(null);
    setBusy(true);
    try {
      const file =
        (ready.current?.spots === spots && ready.current.file) ||
        new File(
          [await spotsToFile(spots, spotLabel, withPhotos)],
          `funges-spots-${localDay()}.json`,
          { type: 'application/json' }
        );
      const given = await giveFile(file);
      ready.current = given ? null : { spots, file };
      if (!given) setMessage({ text: t('backup.ready') });
    } finally {
      setBusy(false);
    }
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
      <div className='container mx-auto max-w-3xl px-4 py-8'>
        <h1 className='text-3xl leading-tight font-semibold text-foreground sm:text-4xl'>
          {t('title')}
        </h1>
        <p className='mt-3 text-muted-foreground'>{t('lead')}</p>
        <div className='mt-6 flex flex-wrap gap-3'>
          <Button onClick={() => setTarget({ here: true })}>
            <MapPin />
            {t('saveHere')}
          </Button>
          <Button variant='outline' asChild>
            <Link to='/map'>
              <Map />
              {t('openMap')}
            </Link>
          </Button>
        </div>

        {spots.length === 0 ? (
          <section className='mt-8 rounded-card bg-card p-6 elevation-raised'>
            <h2 className='text-xl font-semibold text-foreground'>
              {t('empty.title')}
            </h2>
            <p className='mt-2 text-muted-foreground'>{t('empty.text')}</p>
          </section>
        ) : forecasts === null ? (
          <SkeletonGroup
            label={tCommon('common.loading')}
            className='mt-8 flex flex-col gap-4'
          >
            {spots.slice(0, 3).map(spot => (
              <Skeleton key={spot.id} className='h-44 rounded-card' />
            ))}
          </SkeletonGroup>
        ) : (
          <>
            <ul className='mt-8 flex flex-col gap-4'>
              {sorted.map(spot => (
                <li
                  key={spot.id}
                  className='flex flex-col gap-4 rounded-card bg-card p-5 elevation-raised sm:p-6'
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

        <section
          aria-labelledby='spots-backup'
          className='mt-10 border-t border-border pt-8'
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
                : 'mt-3 text-sm text-foreground'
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
