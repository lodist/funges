import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from '@tanstack/react-router';
import SEO from '@/components/SEO';
import { DataHeader } from '@/components/data/DataHeader';
import { MoreReports } from '@/components/data/MoreReports';
import { PlaceSelect } from '@/components/data/PlaceSelect';
import { SeasonCountdown } from '@/components/data/SeasonCountdown';
import { YearStrip } from '@/components/data/YearStrip';
import {
  useAtlasIndex,
  useAtlasPlace,
  useDayWords,
  usePlaceName,
} from '@/components/data/use-atlas';
import { usePlay } from '@/components/data/use-play';
import styles from '@/components/data/Report.module.scss';
import own from './MushroomYearPage.module.scss';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { useSpeciesData } from '@/data/species';
import { Pause, Play } from '@/lib/icons';
import {
  type AtlasIndex,
  type AtlasPlace,
  IN_SEASON,
  curveAt,
  dayOfYear,
} from '@/lib/season-atlas';
import {
  YEAR_DAYS,
  fullestMonth,
  inSeasonOn,
  openingDay,
  seasonRows,
  seasonStatus,
  spanLength,
} from '@/lib/season-year';
import { cn, getSpeciesImage } from '@/lib/utils';
import { Route } from '@/routes/data_.mushroom-year';
import { useMapStore } from '@/store/mapStore';

/** The place the report opens on: where the visitor's map is. */
const OPENS = {
  NE: 'europe',
  SE: 'europe',
  USE: 'united-states',
  USW: 'united-states',
  ANZ: 'australia-and-new-zealand',
  RU: 'russia',
} as const;
const PLAY_SECONDS = 30;
/** Mushrooms listed after the next one. */
const LATER = 5;
/** A ridge is this many days per point: a curve of 12 values needs no more. */
const RIDGE_STEP = 5;

export default function MushroomYearPage() {
  const { t } = useTranslation(['reports', 'common']);
  const search = Route.useSearch();
  const region = useMapStore(s => s.forecastRegion);
  const index = useAtlasIndex();
  const id = search.place ?? OPENS[region];
  const summary =
    index.data?.places.find(p => p.id === id) ??
    index.data?.places.find(p => p.id === OPENS[region]);
  const place = useAtlasPlace(summary?.id);

  return (
    <div className='container mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:py-8'>
      <DataHeader active='year' />
      {index.isError || place.isError ? (
        <p className='text-muted-foreground'>
          {t('common:data.atlas.unavailable')}
        </p>
      ) : index.data && place.data ? (
        <Year index={index.data} place={place.data} />
      ) : (
        <SkeletonGroup>
          <Skeleton className='h-160 w-full rounded-card' />
        </SkeletonGroup>
      )}
    </div>
  );
}

function Year({ index, place }: { index: AtlasIndex; place: AtlasPlace }) {
  const { t } = useTranslation(['reports', 'common']);
  const navigate = useNavigate();
  const words = useDayWords();
  const placeName = usePlaceName();
  const speciesData = useSpeciesData();
  const nameOf = (key: string) =>
    speciesData.find(s => s.id === key)?.name ?? key;
  const today = dayOfYear(new Date());
  const species = place.species;

  // From today, whatever day the year shows.
  const { next, later, current } = useMemo(() => {
    const all = Object.entries(species).flatMap(([id, { curve }]) => {
      const status = seasonStatus(curve, today);
      return status ? [{ id, curve, status }] : [];
    });
    const waiting = all.flatMap(s =>
      s.status.kind === 'next' ? [{ ...s, status: s.status }] : []
    );
    waiting.sort((a, b) => a.status.days - b.status.days);
    const left = (s: (typeof all)[number]) =>
      s.status.kind === 'now' ? s.status.days : Infinity;
    return {
      next: waiting[0],
      later: waiting.slice(1, 1 + LATER),
      current: all
        .filter(s => s.status.kind !== 'next')
        .sort((a, b) => left(a) - left(b)),
    };
  }, [species, today]);

  const play = usePlay({
    first: 1,
    last: YEAR_DAYS,
    rest: today,
    seconds: PLAY_SECONDS,
    loop: true,
    // In the quiet months it opens on the next season instead.
    from: next && current.length < 3 ? openingDay(next.curve, today) : today,
  });
  const day = play.value;
  const pName = placeName(place);
  const total = Object.keys(species).length;

  const { rows, counts, fullest } = useMemo(() => {
    const perDay = Array.from(
      { length: YEAR_DAYS },
      (_, i) => inSeasonOn(species, i + 1).length
    );
    const most = Math.max(1, ...perDay);
    return {
      rows: seasonRows(Object.entries(species)).rows.map(row => ({
        ...row,
        ridge: ridge(species[row.id].curve),
      })),
      counts: perDay.map(n => n / most),
      fullest: fullestMonth(species),
    };
  }, [species]);
  const now = inSeasonOn(species, day);

  const at = (d: number) => `${((d - 0.5) / YEAR_DAYS) * 100}%`;
  const link = (id: string) => ({
    place: place.id,
    species: index.slugs[id] ?? id,
  });

  return (
    <article className={styles.report}>
      <SEO
        title={t('year.seoTitle', { place: pName })}
        description={t('year.seoDescription')}
      />
      <header className={styles.scene} ref={play.stage}>
        <div className={cn(styles.words, own.words)}>
          <div className={styles.picks}>
            <PlaceSelect
              places={index.places}
              value={place.id}
              onSelect={to =>
                void navigate({
                  to: '/data/mushroom-year',
                  search: { place: to.id },
                  resetScroll: false,
                })
              }
            />
          </div>
          <h1>{t('year.title', { place: pName })}</h1>
          <p className={own.live} aria-hidden='true'>
            <strong>{now.length}</strong>
            <span>{t('year.inSeason', { date: words.dayLong(day) })}</span>
          </p>
          <p className={styles.lead}>
            {t('year.lead', {
              month: words.month(fullest.month),
              most: fullest.count,
              total,
            })}
          </p>
        </div>

        <div className={own.ridges} role='group' aria-label={t('year.chart')}>
          <div className={own.plot} aria-hidden='true'>
            <span className={own.today} style={{ left: at(today) }} />
            <span className={own.cursor} style={{ left: at(day) }} />
          </div>
          <ul>
            {rows.map(row => {
              const height = curveAt(species[row.id].curve, day);
              const on = height >= IN_SEASON;
              return (
                <li key={row.id}>
                  <Link
                    to='/data/seasons/$place/$species'
                    params={link(row.id)}
                    className={cn(own.ridge, on && own.on, 'focus-ring')}
                  >
                    <img
                      src={getSpeciesImage(row.id) ?? ''}
                      alt=''
                      loading='lazy'
                    />
                    <span className={own.name}>{nameOf(row.id)}</span>
                    <span className={own.hill} aria-hidden='true'>
                      <svg
                        viewBox={`0 0 ${YEAR_DAYS} 100`}
                        preserveAspectRatio='none'
                      >
                        <path className={own.fill} d={`${row.ridge}V100H0Z`} />
                        <path className={own.crest} d={row.ridge} />
                      </svg>
                      <span
                        className={own.dot}
                        style={{ left: at(day), top: `${(1 - height) * 100}%` }}
                      />
                    </span>
                    <span className='sr-only'>
                      {row.spans
                        .map(s =>
                          spanLength(s) === YEAR_DAYS
                            ? t('year.now.allYear')
                            : `${words.dayLong(s[0])} – ${words.dayLong(s[1])}`
                        )
                        .join(', ')}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>

        <div className={styles.strip}>
          <button
            type='button'
            className={cn(styles.play, 'focus-ring')}
            onClick={play.toggle}
            aria-label={t(
              play.playing
                ? 'common:data.atlas.pause'
                : 'common:data.atlas.play'
            )}
          >
            {play.playing ? <Pause /> : <Play />}
          </button>
          <YearStrip
            values={counts}
            day={day}
            today={today}
            onDay={play.seek}
            label={t('year.strip')}
          />
        </div>
      </header>

      {next ? (
        <div className={styles.pair}>
          <figure className={styles.photo}>
            <img
              // The next mushroom's photograph starts its own slow zoom.
              key={next.id}
              src={getSpeciesImage(next.id) ?? ''}
              alt={nameOf(next.id)}
            />
          </figure>
          <SeasonCountdown
            label={t('year.nextUp', { species: nameOf(next.id) })}
            place={pName}
            curve={next.curve}
            status={next.status}
            today={today}
          />
        </div>
      ) : null}

      <section className={styles.section}>
        <div className={styles.intro}>
          <h2>{t('year.now.title')}</h2>
          <p>
            {t(current.length ? 'year.now.text' : 'year.now.none', {
              place: pName,
            })}
          </p>
        </div>
        <ul className={cn(styles.body, styles.rows)}>
          {current.map(({ id, status }) => (
            <MushroomRow
              key={id}
              id={id}
              name={nameOf(id)}
              params={link(id)}
              when={
                status.kind === 'now'
                  ? t('year.now.left', { count: status.days })
                  : t('year.now.allYear')
              }
              through={
                status.kind === 'now'
                  ? 1 - status.days / spanLength(status.span)
                  : undefined
              }
            />
          ))}
        </ul>
      </section>

      {later.length ? (
        <section className={styles.section}>
          <div className={styles.intro}>
            <h2>{t('year.next.title')}</h2>
            <p>{t('year.next.text', { place: pName })}</p>
            <p className={styles.quiet}>{t('year.note')}</p>
          </div>
          <ul className={cn(styles.body, styles.rows)}>
            {later.map(({ id, status }) => (
              <MushroomRow
                key={id}
                id={id}
                name={nameOf(id)}
                params={link(id)}
                when={t('year.next.in', { count: status.days })}
              />
            ))}
          </ul>
        </section>
      ) : null}
      <MoreReports after='year' />
    </article>
  );
}

function MushroomRow({
  id,
  name,
  params,
  when,
  through,
}: {
  id: string;
  name: string;
  params: { place: string; species: string };
  when: string;
  /** How far through its season it is, 0-1. */
  through?: number;
}) {
  return (
    <li>
      <Link
        to='/data/seasons/$place/$species'
        params={params}
        className={cn(styles.row, 'focus-ring')}
      >
        <img src={getSpeciesImage(id) ?? ''} alt='' loading='lazy' />
        <div className={styles.rowBody}>
          <div className={styles.rowHead}>
            <span>{name}</span>
            <span className='text-sm text-muted-foreground'>{when}</span>
          </div>
          {through === undefined ? null : (
            <span className={own.through} aria-hidden='true'>
              <span style={{ width: `${through * 100}%` }} />
            </span>
          )}
        </div>
      </Link>
    </li>
  );
}

/** A curve as a line across the year, 100 at the foot and 0 at the peak. */
function ridge(curve: number[]): string {
  const days = [];
  for (let d = 0; d <= YEAR_DAYS; d += RIDGE_STEP) days.push(d);
  return `M${days
    .map(
      d =>
        `${d} ${(100 - curveAt(curve, Math.min(YEAR_DAYS, Math.max(1, d))) * 100).toFixed(1)}`
    )
    .join('L')}`;
}
