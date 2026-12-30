import { useEffect, useState } from 'react';
import { Marker, type MapMouseEvent, type MapTouchEvent } from 'maplibre-gl';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { SpotCard } from '@/components/SpotCard';
import { SpotDialog, type SpotTarget } from '@/components/SpotDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { usePWA } from '@/hooks/use-pwa';
import { useSpotScores } from '@/hooks/use-spot-scores';
import { useSpotText } from '@/hooks/use-spot-text';
import { BAND_ACTIVE_CLASS, BAND_GHOST_CLASS } from '@/lib/band-surface';
import { List, MapPin, Plus } from '@/lib/icons';
import { useSpots, type Spot } from '@/lib/spots';
import { useMapStore } from '@/store/mapStore';

const LONG_PRESS_MS = 550;
/** A finger that moves further is panning. */
const STILL_PX = 10;
/** Close enough to see the wood around a spot just saved. */
const SPOT_ZOOM = 12;
const MARKER_CLASS = 'my-spot-marker';

/** The visitor's own spots on the map: their pins, the button that saves one
 *  where they stand, and a long press (a right click with a mouse) for any
 *  other place. */
export default function MapSpots() {
  const { t } = useTranslation('spots');
  const navigate = useNavigate();
  const spots = useSpots();
  const { spotLabel } = useSpotText();
  const { mapRef, darkLayersVisible, setCenter, setZoom } = useMapStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [target, setTarget] = useState<SpotTarget | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = spots.find(spot => spot.id === openId);

  // A long press or right click: a new spot there.
  useEffect(() => {
    if (!mapRef) return;
    const container = mapRef.getCanvasContainer();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: MapTouchEvent['point'] | null = null;
    let pressed = false;
    const cancel = () => clearTimeout(timer);
    // Android fires contextmenu for the same press the timer catches.
    const open = ({ lng, lat }: MapMouseEvent['lngLat']) =>
      setTarget(current => current ?? { lat, lon: lng });
    const onMarker = (event: Event) =>
      event.target instanceof Element &&
      event.target.closest(`.${MARKER_CLASS}`) !== null;

    const touchStart = (event: MapTouchEvent) => {
      cancel();
      pressed = false;
      if (event.points.length !== 1 || onMarker(event.originalEvent)) return;
      start = event.point;
      timer = setTimeout(() => {
        pressed = true;
        open(event.lngLat);
      }, LONG_PRESS_MS);
    };
    const touchMove = (event: MapTouchEvent) => {
      if (start && event.point.dist(start) > STILL_PX) cancel();
    };
    const contextMenu = (event: MapMouseEvent) => {
      if (onMarker(event.originalEvent)) return;
      event.originalEvent.preventDefault();
      cancel();
      open(event.lngLat);
    };
    // Some phones end a long press with a click, which would open the area's
    // panel behind the form.
    const click = (event: MouseEvent) => {
      if (pressed) event.stopPropagation();
      pressed = false;
    };

    mapRef.on('touchstart', touchStart);
    mapRef.on('touchmove', touchMove);
    mapRef.on('touchend', cancel);
    mapRef.on('touchcancel', cancel);
    mapRef.on('contextmenu', contextMenu);
    container.addEventListener('click', click, { capture: true });
    return () => {
      cancel();
      mapRef.off('touchstart', touchStart);
      mapRef.off('touchmove', touchMove);
      mapRef.off('touchend', cancel);
      mapRef.off('touchcancel', cancel);
      mapRef.off('contextmenu', contextMenu);
      container.removeEventListener('click', click, { capture: true });
    };
  }, [mapRef]);

  // The pins. Labels change with the language, so they are part of the key.
  const labels = spots.map(spotLabel);
  const labelKey = labels.join('\n');
  useEffect(() => {
    if (!mapRef) return;
    // An SVG fill takes no var(): the resolved step that reads on this map.
    const color = getComputedStyle(document.documentElement)
      .getPropertyValue(darkLayersVisible ? '--happy-300' : '--happy-700')
      .trim();
    const markers = spots.map((spot, index) => {
      const marker = new Marker({ color, className: MARKER_CLASS })
        .setLngLat([spot.lon, spot.lat])
        .addTo(mapRef);
      const element = marker.getElement();
      element.setAttribute('role', 'button');
      element.setAttribute('tabindex', '0');
      element.setAttribute('aria-label', labels[index]);
      element.style.cursor = 'pointer';
      // A rim, so the pin reads on dark woodland and on a forecast area alike.
      const rim = `drop-shadow(0 0 1px var(${darkLayersVisible ? '--happy-900' : '--happy-50'}))`;
      element.style.filter = `${rim} ${rim}`;
      element.addEventListener('click', event => {
        event.stopPropagation(); // not the area under the pin
        setOpenId(spot.id);
      });
      element.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        setOpenId(spot.id);
      });
      return marker;
    });
    return () => markers.forEach(marker => marker.remove());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapRef, spots, labelKey, darkLayersVisible]);

  // Saved where the visitor stands, the map may be looking elsewhere.
  const showSaved = (spot: Spot) => {
    if (!target || !('here' in target)) return;
    setCenter([spot.lon, spot.lat]);
    setZoom(Math.max(useMapStore.getState().zoom, SPOT_ZOOM));
  };

  return (
    <>
      {/* Not modal: the form opened from the menu keeps the page usable. */}
      <DropdownMenu modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            variant='ghost'
            size='icon'
            className={menuOpen ? BAND_ACTIVE_CLASS : BAND_GHOST_CLASS}
            title={t('title')}
            aria-label={t('title')}
          >
            <MapPin className='h-4 w-4' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='max-w-64'>
          <DropdownMenuItem
            className='min-h-11'
            onSelect={() => setTarget({ here: true })}
          >
            <Plus />
            {t('saveHere')}
          </DropdownMenuItem>
          <DropdownMenuItem
            className='min-h-11'
            onSelect={() => void navigate({ to: '/spots' })}
          >
            <List />
            {t('title')}
          </DropdownMenuItem>
          <p className='px-4 pt-1 pb-2 text-xs text-muted-foreground'>
            {t(
              window.matchMedia('(pointer: coarse)').matches
                ? 'hint.touch'
                : 'hint.mouse'
            )}
          </p>
        </DropdownMenuContent>
      </DropdownMenu>

      {opened ? (
        <OpenedSpot
          spot={opened}
          label={spotLabel(opened)}
          onClose={() => setOpenId(null)}
          onEdit={() => {
            setOpenId(null);
            setTarget({ spot: opened });
          }}
        />
      ) : null}
      <SpotDialog
        target={target}
        onClose={() => setTarget(null)}
        onSaved={showSaved}
      />
    </>
  );
}

function OpenedSpot({
  spot,
  label,
  onClose,
  onEdit,
}: {
  spot: Spot;
  label: string;
  onClose: () => void;
  onEdit: () => void;
}) {
  const { t } = useTranslation('spots');
  const { isOnline } = usePWA();
  const forecast = useSpotScores([spot])?.get(spot.id);
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader className='px-8 sm:px-0 sm:pr-10'>
          <DialogTitle className='break-words'>{label}</DialogTitle>
        </DialogHeader>
        <SpotCard
          spot={spot}
          forecast={forecast}
          online={isOnline}
          onEdit={onEdit}
        />
        {forecast && spot.species.some(entry => entry.id) ? (
          <p className='text-xs text-muted-foreground'>{t('scoreNote')}</p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
