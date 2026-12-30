import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Button } from '@/components/ui/button';
import { getSpeciesById } from '@/data/species';
import { useSpotPhoto } from '@/hooks/use-spot-photo';
import { useSpotText } from '@/hooks/use-spot-text';
import { BAND_BUTTON_CLASS } from '@/lib/band-surface';
import { basemapStyle } from '@/lib/basemap-style';
import { MapPin, Maximize2 } from '@/lib/icons';
import { onStyleLost } from '@/lib/map-style-lost';
import { hydrateOfflineSources } from '@/lib/offlineCache';
import { protocol } from '@/lib/pmtiles-protocol';
import { groupSpots } from '@/lib/spot-groups';
import type { Spot } from '@/lib/spots';
import { cn, getSpeciesImage } from '@/lib/utils';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
maplibregl.addProtocol('pmtiles', protocol.tile);

/** The basemap's source, a name in every language. */
const OSM = '© OpenStreetMap';
/** The closest the map goes: the valley around a spot, not the spot. */
const CLOSEST = 11;
/** Closer than this, two photos cover each other and share one place. */
const APART_PX = 34;
/** From this width the words lie over the map's left side (the page's
 *  container query, @3xl). */
const WIDE_PX = 768;

/** The dark basemap in the brand's greens: the water is the band itself, so the
 *  land rises out of the page's header. MapLibre reads no var(), so these are
 *  the --happy steps as literals. */
const GREENS: Record<string, Record<string, unknown>> = {
  background: { 'background-color': '#00280b' },
  earth: { 'fill-color': '#005e25' },
  landuse_green: { 'fill-color': '#00ac4e', 'fill-opacity': 0.16 },
  hillshade: { 'raster-opacity': 0.62 },
  water: { 'fill-color': '#00280b' },
  waterway: { 'line-color': '#00280b' },
  boundary_region: { 'line-color': '#93e4a4', 'line-opacity': 0.25 },
  boundary_country: { 'line-color': '#93e4a4', 'line-opacity': 0.55 },
  road_minor: { 'line-opacity': 0 },
  road_medium: { 'line-color': '#93e4a4', 'line-opacity': 0.1 },
  road_major: { 'line-color': '#93e4a4', 'line-opacity': 0.2 },
};
const LABEL = { 'text-color': '#ccf4d3', 'text-halo-color': '#00280b' };

async function greenStyle() {
  const style = await basemapStyle('/funges_style_dark.json');
  delete style.sprite; // no icons here, and none to wait for
  for (const layer of style.layers)
    layer.paint = {
      ...layer.paint,
      ...GREENS[layer.id],
      ...(layer.type === 'symbol' ? LABEL : {}),
    } as typeof layer.paint;
  return style;
}

const boundsOf = (spots: Spot[]) =>
  spots.reduce(
    (bounds, spot) => bounds.extend([spot.lon, spot.lat]),
    new maplibregl.LngLatBounds()
  );

/** Room for the photos at the edges, and for the words on a wide screen. */
function fitOptions(container: HTMLElement): maplibregl.FitBoundsOptions {
  const { clientWidth: width } = container;
  return {
    padding:
      width >= WIDE_PX
        ? { top: 88, right: 64, bottom: 36, left: Math.min(width / 2, 460) }
        : { top: 58, right: 40, bottom: 14, left: 40 },
    maxZoom: CLOSEST,
  };
}

/**
 * Every spot of the visitor on one map of the land, each as its photo. It does
 * not move under a finger, so the page scrolls on past it; a press on a photo
 * leads to its card, a press on several opens up the place they share.
 */
export default function SpotsMap({
  spots,
  activeId,
  onPick,
  onFail,
}: {
  /** The one listed first shows where several share a place. */
  spots: Spot[];
  /** The spot whose card the visitor is on. */
  activeId: string | null;
  onPick: (id: string) => void;
  /** No map on this device: the page shows a photograph instead. */
  onFail: () => void;
}) {
  const { t } = useTranslation('spots');
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  // Bumping it rebuilds the map; see onStyleLost.
  const [rebuilds, setRebuilds] = useState(0);
  const [painted, setPainted] = useState(false);
  const [groups, setGroups] = useState<string[][]>([]);
  const [closer, setCloser] = useState(false);
  const latest = useRef({ spots, closer, onFail });
  latest.current = { spots, closer, onFail };

  useEffect(() => {
    let live = true;
    let made: maplibregl.Map | null = null;
    let stopWatching: (() => void) | undefined;
    // Offline, the downloaded map packages stand in.
    Promise.all([greenStyle(), hydrateOfflineSources().catch(() => {})])
      .then(([style]) => {
        if (!live || !container.current) return;
        const m = new maplibregl.Map({
          container: container.current,
          style,
          bounds: boundsOf(latest.current.spots),
          fitBoundsOptions: fitOptions(container.current),
          interactive: false,
          attributionControl: false,
          fadeDuration: 0,
        });
        made = m;
        m.on('load', () => setPainted(true));
        m.on('resize', () => {
          if (latest.current.closer) return;
          m.fitBounds(boundsOf(latest.current.spots), {
            ...fitOptions(m.getContainer()),
            animate: false,
          });
        });
        stopWatching = onStyleLost(m, () => setRebuilds(n => n + 1));
        setMap(m);
      })
      .catch(() => live && latest.current.onFail());
    return () => {
      live = false;
      stopWatching?.();
      made?.remove();
      setMap(null);
      setPainted(false);
      setCloser(false);
    };
  }, [rebuilds]);

  const fit = (some: Spot[]) =>
    map?.fitBounds(boundsOf(some), {
      ...fitOptions(map.getContainer()),
      duration: 1200,
    });

  // The photos regroup once the view rests, and when a spot comes or goes.
  useEffect(() => {
    if (!map) return;
    const regroup = () =>
      setGroups(
        groupSpots(
          latest.current.spots.map(({ id, lon, lat }) => ({
            id,
            ...map.project([lon, lat]),
          })),
          APART_PX
        )
      );
    regroup();
    map.on('moveend', regroup);
    return () => {
      map.off('moveend', regroup);
    };
  }, [map, spots]);

  // Sorted: the list's order follows the scores, the places stay the same.
  const places = spots
    .map(({ lat, lon }) => `${lat},${lon}`)
    .sort()
    .join(' ');
  const fitted = useRef(places);
  useEffect(() => {
    if (!map || fitted.current === places) return;
    fitted.current = places;
    setCloser(false);
    fit(latest.current.spots);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, places]);

  const press = (group: Spot[]) => {
    if (map && group.length > 1) {
      const camera = map.cameraForBounds(
        boundsOf(group),
        fitOptions(map.getContainer())
      );
      if (camera?.zoom && camera.zoom - map.getZoom() > 0.3) {
        setCloser(true);
        fit(group);
        return;
      }
    }
    onPick(group[0].id);
  };

  return (
    <div className='relative size-full'>
      <div
        ref={container}
        className={cn(
          // The land sinks into the band under the words, the photos do not.
          'size-full opacity-0 transition-opacity duration-slow ease-standard [&_canvas]:mask-t-from-80% @3xl:[&_canvas]:[mask-image:linear-gradient(to_right,rgb(0_0_0/0)_4rem,rgb(0_0_0/0.14)_23rem,rgb(0_0_0)_32rem)]',
          painted && 'opacity-100'
        )}
      />
      {map
        ? groups.map((ids, index) => {
            const group = ids.flatMap(
              id => spots.find(spot => spot.id === id) ?? []
            );
            if (group.length === 0) return null;
            const active = ids.includes(activeId ?? '');
            return (
              <OnMap key={ids[0]} map={map} spot={group[0]} front={active}>
                <SpotMedallion
                  group={group}
                  active={active}
                  delay={index * 60}
                  onPress={() => press(group)}
                />
              </OnMap>
            );
          })
        : null}
      <a
        href='https://www.openstreetmap.org/copyright'
        target='_blank'
        rel='noopener noreferrer'
        className='focus-ring absolute right-4 bottom-2 rounded-sm text-xs font-normal text-happy-100 hover:text-happy-50'
      >
        {OSM}
      </a>
      {closer ? (
        <Button
          className={cn(BAND_BUTTON_CLASS, 'absolute top-4 right-4 z-10')}
          onClick={() => {
            setCloser(false);
            fit(spots);
          }}
        >
          <Maximize2 />
          {t('showAll')}
        </Button>
      ) : null}
    </div>
  );
}

/** Holds its children on the map, their foot on the spot. */
function OnMap({
  map,
  spot,
  front,
  children,
}: {
  map: maplibregl.Map;
  spot: Spot;
  front: boolean;
  children: ReactNode;
}) {
  const [element] = useState(() => document.createElement('div'));
  useEffect(() => {
    const marker = new maplibregl.Marker({ element, anchor: 'bottom' })
      .setLngLat([spot.lon, spot.lat])
      .addTo(map);
    return () => {
      marker.remove();
    };
  }, [map, element, spot.lon, spot.lat]);
  useEffect(() => {
    element.style.zIndex = front ? '2' : '';
  }, [element, front]);
  return createPortal(children, element);
}

/** A spot's own photo, its species' or a pin, in a ring that points at the
 *  place; its name comes with the pointer or the keyboard. */
function SpotMedallion({
  group,
  active,
  delay,
  onPress,
}: {
  group: Spot[];
  active: boolean;
  delay: number;
  onPress: () => void;
}) {
  const { spotLabel, speciesLabel } = useSpotText();
  const [{ photo, species }] = group;
  const own = useSpotPhoto(photo);
  const listed = species?.id ? getSpeciesById(species.id) : undefined;
  const image = own ?? (listed ? getSpeciesImage(listed.id) : null);
  return (
    <button
      type='button'
      onClick={onPress}
      aria-label={group.map(spotLabel).join('; ')}
      style={{ animationDelay: `${delay}ms` }}
      className='focus-ring group animate-in fade-in-0 zoom-in-50 fill-mode-backwards relative mb-2 block size-11 rounded-full transition-none duration-slow ease-standard'
    >
      <span
        aria-hidden='true'
        className={cn(
          'absolute -bottom-1 left-1/2 size-3 -translate-x-1/2 rotate-45 rounded-xs',
          active ? 'bg-happy-500' : 'bg-happy-50 dark:bg-happy-50'
        )}
      />
      <span
        className={cn(
          'relative grid size-full place-items-center overflow-hidden rounded-full bg-happy-50 dark:bg-happy-50 text-happy-900 ring-2 elevation-floating',
          active ? 'ring-happy-500' : 'ring-happy-50'
        )}
      >
        {image ? (
          <img src={image} alt='' className='size-full object-cover' />
        ) : (
          <MapPin className='size-5' />
        )}
      </span>
      {group.length > 1 ? (
        <span className='absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-happy-500 px-1 text-xs font-bold text-happy-900 tabular-nums'>
          {group.length}
        </span>
      ) : (
        <span
          className={cn(
            'pointer-events-none absolute bottom-full left-1/2 mb-2.5 w-max max-w-44 -translate-x-1/2 truncate rounded-full bg-happy-50 dark:bg-happy-50 px-3 py-1 text-xs font-semibold text-happy-900 opacity-0 transition-opacity duration-fast group-hover:opacity-100 group-focus-visible:opacity-100',
            active && 'opacity-100'
          )}
        >
          {speciesLabel(species)}
        </span>
      )}
    </button>
  );
}
