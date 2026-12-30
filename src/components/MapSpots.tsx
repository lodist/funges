import { useEffect, useState } from 'react';
import { Marker, type MapMouseEvent, type MapTouchEvent } from 'maplibre-gl';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { SpotCard } from '@/components/SpotCard';
import { SpotDialog, type SpotTarget } from '@/components/SpotDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { usePWA } from '@/hooks/use-pwa';
import { useSpotScores } from '@/hooks/use-spot-scores';
import { useSpotText } from '@/hooks/use-spot-text';
import { BAND_ACTIVE_CLASS, BAND_GHOST_CLASS } from '@/lib/band-surface';
import { Eye, EyeOff, List, MapPin, MapPinOff, Plus } from '@/lib/icons';
import { SPOT_KINDS, spotKind, type SpotKind } from '@/lib/spot-kinds';
import { scoreOf } from '@/lib/spot-scores';
import { useSpots, type Spot } from '@/lib/spots';
import { cn } from '@/lib/utils';
import { useMapStore } from '@/store/mapStore';

const LONG_PRESS_MS = 550;
/** A finger that moves further is panning. */
const STILL_PX = 10;
/** Close enough to see the wood around a spot just saved. */
const SPOT_ZOOM = 12;
const MARKER_CLASS = 'my-spot-marker';
/** The logo's red, no map theme has a red ground, in a rim that says what grows
 *  there and holds the pin on the red end of the habitat ramp. A finger gets
 *  44px. */
const PIN_CLASS = `${MARKER_CLASS} focus-ring cursor-pointer rounded-full before:absolute before:-inset-[3px] pointer-coarse:before:-inset-x-[13px] pointer-coarse:before:-inset-y-2.5`;
const RIM: Record<SpotKind, { stroke: string; border: string }> = {
  mushroom: { stroke: 'stroke-spot-mushroom', border: 'border-spot-mushroom' },
  plant: { stroke: 'stroke-spot-plant', border: 'border-spot-plant' },
  flower: { stroke: 'stroke-spot-flower', border: 'border-spot-flower' },
  berry: { stroke: 'stroke-spot-berry', border: 'border-spot-berry' },
  unknown: { stroke: 'stroke-spot-unknown', border: 'border-spot-unknown' },
};
const pin = (
  kind: SpotKind
) => `<svg aria-hidden="true" width="18" height="24" viewBox="0 0 18 24" class="relative block overflow-visible fill-spot-pin ${RIM[kind].stroke} drop-shadow-md">
  <path class="fill-none stroke-happy-900/75" stroke-width="5" d="M9 23C9 23 17 14.3 17 8.8A8 8 0 0 0 1 8.8C1 14.3 9 23 9 23Z"/>
  <path stroke-width="3" d="M9 23C9 23 17 14.3 17 8.8A8 8 0 0 0 1 8.8C1 14.3 9 23 9 23Z"/>
  <circle cx="9" cy="9" r="3" class="fill-happy-50 stroke-none"/>
</svg>`;

/** The visitor's own spots on the map: their pins, the button that saves one
 *  where they stand, and a long press (a right click with a mouse) for any
 *  other place. */
export default function MapSpots() {
  const { t } = useTranslation('spots');
  const navigate = useNavigate();
  const spots = useSpots();
  const { spotLabel } = useSpotText();
  const {
    mapRef,
    spotsVisible,
    setSpotsVisible,
    spotKindsHidden,
    setSpotKindVisible,
    setCenter,
    setZoom,
  } = useMapStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [target, setTarget] = useState<SpotTarget | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = spots.find(spot => spot.id === openId);
  const shown = spotsVisible
    ? spots.filter(
        ({ species }) => !spotKindsHidden.includes(spotKind(species))
      )
    : [];
  const hidden = shown.length === 0 && spots.length > 0;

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
  const labelKey = spots.map(spotLabel).join('\n');
  useEffect(() => {
    if (!mapRef || shown.length === 0) return;
    // From north to south, so a pin overlaps the one behind it.
    const pins = [...shown]
      .sort((a, b) => b.lat - a.lat)
      .map(spot => {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = PIN_CLASS;
        element.innerHTML = pin(spotKind(spot.species));
        element.setAttribute('aria-label', spotLabel(spot));
        const marker = new Marker({ element, anchor: 'bottom' })
          .setLngLat([spot.lon, spot.lat])
          .addTo(mapRef);
        return { spot, element, marker };
      });
    // The touch areas of close pins overlap: the pin nearest the finger wins.
    const nearest = ({ clientX, clientY }: MouseEvent) => {
      const distance = (element: HTMLElement) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return Math.hypot(x + width / 2 - clientX, y + height / 2 - clientY);
      };
      return pins.reduce((best, pin) =>
        distance(pin.element) < distance(best.element) ? pin : best
      ).spot;
    };
    pins.forEach(({ spot, element }) =>
      element.addEventListener('click', event => {
        event.stopPropagation(); // not the area under the pin
        // A click without a pointer comes from the keyboard.
        setOpenId((event.detail === 0 ? spot : nearest(event)).id);
      })
    );
    return () => pins.forEach(({ marker }) => marker.remove());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapRef, spots, labelKey, spotsVisible, spotKindsHidden]);

  // Saved where the visitor stands, the map may be looking elsewhere.
  const showSaved = (spot: Spot) => {
    setSpotsVisible(true);
    setSpotKindVisible(spotKind(spot.species), true);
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
            {hidden ? (
              <MapPinOff className='h-4 w-4' />
            ) : (
              <MapPin className='h-4 w-4' />
            )}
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
          <p className='-mt-1 pr-4 pb-2 pl-10 text-xs text-muted-foreground'>
            {t(
              window.matchMedia('(pointer: coarse)').matches
                ? 'hint.touch'
                : 'hint.mouse'
            )}
          </p>
          <DropdownMenuItem
            className='min-h-11'
            onSelect={() => void navigate({ to: '/spots' })}
          >
            <List />
            {t('title')}
          </DropdownMenuItem>
          {spots.length > 0 ? (
            <DropdownMenuItem
              className='min-h-11'
              onSelect={event => {
                // Shown again, the kinds to pick from are right below.
                if (!spotsVisible) event.preventDefault();
                setSpotsVisible(!spotsVisible);
              }}
            >
              {spotsVisible ? <EyeOff /> : <Eye />}
              {t(spotsVisible ? 'pins.hide' : 'pins.show')}
            </DropdownMenuItem>
          ) : null}
          {spots.length > 0 && spotsVisible ? (
            <DropdownMenuGroup aria-label={t('pins.kinds')}>
              <DropdownMenuSeparator />
              {SPOT_KINDS.map(kind => (
                <DropdownMenuCheckboxItem
                  key={kind}
                  className='min-h-11'
                  checked={!spotKindsHidden.includes(kind)}
                  onCheckedChange={visible => setSpotKindVisible(kind, visible)}
                >
                  <span
                    aria-hidden='true'
                    className={cn(
                      'size-4 shrink-0 rounded-full border-3 bg-spot-pin ring-1 ring-happy-900/75',
                      RIM[kind].border
                    )}
                  />
                  {t(`pins.${kind}`)}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      {opened ? (
        <OpenedSpot
          spot={opened}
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
  onClose,
  onEdit,
}: {
  spot: Spot;
  onClose: () => void;
  onEdit: () => void;
}) {
  const { t } = useTranslation('spots');
  const { isOnline } = usePWA();
  const forecast = useSpotScores([spot])?.get(spot.id);
  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      {/* The photo runs to the dialog's edges. */}
      <DialogContent
        aria-describedby={undefined}
        // The card, not its Edit button, which Radix would pick.
        onOpenAutoFocus={event => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        className='overflow-hidden outline-none sm:max-w-md *:data-[slot=dialog-body]:gap-0 *:data-[slot=dialog-body]:p-0'
      >
        <SpotCard
          spot={spot}
          forecast={forecast}
          online={isOnline}
          inDialog
          onEdit={onEdit}
        />
        {(scoreOf(spot.species?.id, forecast) ?? 0) >= 1 ? (
          <p className='px-4 pb-4 text-xs text-muted-foreground'>
            {t(isOnline ? 'scoreNote' : 'scoreNoteOffline')}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
