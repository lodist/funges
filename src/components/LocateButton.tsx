import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { BAND_OUTLINE_CLASS } from '@/lib/band-surface';
import { Navigation } from '@/lib/icons';
import { useMapStore } from '@/store/mapStore';

/** "Use my location", until the reader has shared one. The map store only
 *  learns a position from the map's locate control, so a visitor who lands on
 *  another page first never got the nearby scores. */
export function LocateButton({ band = false }: { band?: boolean }) {
  const { t } = useTranslation('common');
  const userLocation = useMapStore(state => state.userLocation);
  const getUserLocation = useMapStore(state => state.getUserLocation);
  const [locating, setLocating] = useState(false);
  const [failed, setFailed] = useState(false);
  if (userLocation) return null;

  const locate = () => {
    setLocating(true);
    setFailed(false);
    getUserLocation()
      .catch(() => setFailed(true))
      .finally(() => setLocating(false));
  };

  return (
    <div className='flex flex-col items-start gap-1'>
      <Button
        variant='outline'
        onClick={locate}
        disabled={locating}
        className={band ? BAND_OUTLINE_CLASS : undefined}
      >
        <Navigation />
        {locating
          ? t('worthForagingNow.locating')
          : t('worthForagingNow.useLocation')}
      </Button>
      {failed ? (
        <p
          role='status'
          className={
            band ? 'text-sm text-happy-50' : 'text-sm text-destructive-text'
          }
        >
          {t('worthForagingNow.locationFailed')}
        </p>
      ) : null}
    </div>
  );
}
