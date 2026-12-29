import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import SEO from '@/components/SEO';
import { PlaceScorecardLine } from '@/components/ForecastScorecard';
import { DataHeader } from '@/components/data/DataHeader';
import { MoreReports } from '@/components/data/MoreReports';
import { PlaceSelect } from '@/components/data/PlaceSelect';
import { SeasonCountdown } from '@/components/data/SeasonCountdown';
import { SeasonMap } from '@/components/data/SeasonMap';
import { YearStrip } from '@/components/data/YearStrip';
import {
  CONTINENT_PLACE,
  useAtlasCurves,
  useAtlasIndex,
  useAtlasPlace,
  useDayWords,
  usePlaceName,
} from '@/components/data/use-atlas';
import { usePlay } from '@/components/data/use-play';
import { useWordsWidth } from '@/components/data/use-words-width';
import styles from '@/components/data/Report.module.scss';
import own from './SeasonAtlasPage.module.scss';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { useSpeciesData } from '@/data/species';
import { ArrowLeft, ArrowRight, Pause, Play } from '@/lib/icons';
import { prefersReducedMotion } from '@/lib/motion';
import { SHEETS } from '@/lib/region-map';
import {
  type AtlasCurve,
  type AtlasIndex,
  type AtlasPlace,
  type AtlasPlaceSummary,
  IN_SEASON,
  RARE_RECORDS,
  type Say,
  atlasDescription,
  atlasTitle,
  curveAt,
  dayOfYear,
  mapView,
  recordsSentence,
  seasonSentences,
} from '@/lib/season-atlas';
import {
  YEAR_DAYS,
  type DaySpan,
  openingDay,
  ownCurves,
  peakDay,
  seasonRows,
  seasonStatus,
} from '@/lib/season-year';
import { cn, getSpeciesImage } from '@/lib/utils';
import {
  indexedLanguage,
  localPlace,
  localizedPath,
  seasonAlternates,
  seasonOfPath,
  seasonPage,
} from '@/lib/seo-pages';

/** The species a place opens on when the one in the URL has no curve there. */
const PREFERRED = ['mushroom', 'morel', 'chant'];
/** Between this and IN_SEASON a season is starting or winding down, not over:
 *  a country's curve averages places that are still going. */
const SHOULDER = 0.2;
/** One year on the map. */
const PLAY_SECONDS = 26;
/** Places the calendar lists before "Show all". */
const PLACES = 14;
const SHEET = {
  EU: SHEETS.NE,
  US: SHEETS.USE,
  ANZ: SHEETS.ANZ,
  RU: SHEETS.RU,
} as const;

export default function SeasonAtlasPage() {
  const { t, i18n } = useTranslation(['common', 'reports']);
  // In English or a country's own language: /data/seasons/germany/porcini/,
  // /de/saison/deutschland/steinpilz/.
  const here = seasonOfPath(useLocation().pathname);
  const speciesKey = here?.species;
  const navigate = useNavigate();
  const index = useAtlasIndex();
  const summary = index.data?.places.find(p => p.id === here?.place);

  const open = (
    to: AtlasPlaceSummary,
    key: string | undefined,
    replace = false
  ) => {
    const pick =
      (key && to.species.includes(key) ? key : undefined) ??
      PREFERRED.find(k => to.species.includes(k)) ??
      to.species[0];
    void navigate({
      to: seasonPage(to.id, pick, i18n.language),
      replace,
      // The map glides on to the next place; the page stays where it is.
      resetScroll: false,
    });
  };

  // A species this place has no curve for: the place's usual one instead.
  const missing =
    summary && !(speciesKey && summary.species.includes(speciesKey));
  useEffect(() => {
    if (missing && summary) open(summary, speciesKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, summary, speciesKey]);

  return (
    <div className='container mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:py-8'>
      <DataHeader active='seasons' />
      {index.isError || (index.data && !summary) ? (
        <div className='flex flex-col items-start gap-4'>
          <SEO
            title={t('common:data.tabs.seasons')}
            description={t('common:data.atlas.subtitle')}
          />
          <p className='text-muted-foreground'>
            {index.isError
              ? t('common:data.atlas.unavailable')
              : t('common:data.atlas.notFound')}
          </p>
          {index.data ? (
            <Button asChild variant='outline'>
              <Link to={seasonPage('europe', 'mushroom', i18n.language)}>
                {t('common:data.atlas.openEurope')}
              </Link>
            </Button>
          ) : null}
        </div>
      ) : index.data && summary && speciesKey && !missing ? (
        <Atlas
          index={index.data}
          summary={summary}
          speciesKey={speciesKey}
          open={open}
        />
      ) : (
        <SkeletonGroup>
          <Skeleton className='h-160 w-full rounded-card' />
        </SkeletonGroup>
      )}
    </div>
  );
}

function Atlas({
  index,
  summary,
  speciesKey,
  open,
}: {
  index: AtlasIndex;
  summary: AtlasPlaceSummary;
  speciesKey: string;
  open: (to: AtlasPlaceSummary, key: string | undefined) => void;
}) {
  const { t, i18n } = useTranslation(['common', 'reports']);
  const { language } = i18n;
  const placeName = usePlaceName();
  const dayWords = useDayWords();
  const speciesName = useSpeciesName();

  const continentId = CONTINENT_PLACE[summary.continent];
  const continent = useAtlasPlace(continentId);
  const place = useAtlasPlace(summary.id);
  const curves = useAtlasCurves();
  const find = (id: string) => index.places.find(p => p.id === id);

  const today = dayOfYear(new Date());
  const curve = place.data?.species[speciesKey];
  const play = usePlay({
    first: 1,
    last: YEAR_DAYS,
    // Without motion the map stands still: at the peak, not on an empty map.
    rest: curve && prefersReducedMotion() ? peakDay(curve.curve) : today,
    from: curve ? openingDay(curve.curve, today) : today,
    seconds: PLAY_SECONDS,
    loop: true,
    ready: Boolean(continent.data && curve),
  });
  const day = play.value;
  // Another mushroom, out of season on the day shown: on to its season.
  const shown = useRef(speciesKey);
  const { playing, restart } = play;
  useEffect(() => {
    if (!curve || shown.current === speciesKey) return;
    shown.current = speciesKey;
    if (playing) restart(openingDay(curve.curve, day));
  }, [curve, speciesKey, playing, restart, day]);
  const [words, inset] = useWordsWidth();

  const pName = placeName(summary);
  const sName = speciesName(speciesKey);
  const status = useMemo(
    () => (curve ? seasonStatus(curve.curve, today) : null),
    [curve, today]
  );
  const photo = getSpeciesImage(speciesKey);
  const values = useMemo(
    () =>
      curve
        ? Array.from({ length: YEAR_DAYS }, (_, i) =>
            curveAt(curve.curve, i + 1)
          )
        : null,
    [curve]
  );

  // The places of this continent whose own finds draw their curve.
  const neighbours = useMemo(() => {
    const all = curves.data;
    if (!all) return [];
    return ownCurves(
      index.places
        .filter(
          p => p.continent === summary.continent && p.kind !== 'continent'
        )
        .map(p => [p.id, all[p.id]?.[speciesKey]])
    );
  }, [curves.data, index, summary.continent, speciesKey]);

  const month = new Date(2026, 0, day).getMonth();

  return (
    <article className={styles.report}>
      <header className={styles.scene} ref={play.stage}>
        <div className={styles.words} ref={words}>
          <Words
            index={index}
            summary={summary}
            speciesKey={speciesKey}
            curve={curve}
            failed={continent.isError || place.isError}
            today={today}
            open={open}
          />
        </div>

        <div className={cn(styles.stage, own.stage)}>
          {continent.data ? (
            <SeasonMap
              className={own.map}
              map={continent.data}
              sheet={SHEET[summary.continent]}
              speciesKey={speciesKey}
              day={day}
              place={summary.id}
              canOpen={id => Boolean(find(id)?.species.includes(speciesKey))}
              onOpen={id => {
                const to = find(id);
                if (to) open(to, speciesKey);
              }}
              nameOf={id => {
                const to = find(id);
                return to ? placeName(to) : '';
              }}
              label={t('common:data.atlas.mapLabel', {
                species: sName,
                place: pName,
                date: dayWords.day(day),
              })}
              insetLeft={inset}
            />
          ) : null}
        </div>

        <div className={cn(styles.strip, own.strip)}>
          <p className={own.month} aria-hidden='true'>
            {dayWords.month(month)}
          </p>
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
          {values ? (
            <YearStrip
              values={values}
              lit={IN_SEASON}
              day={day}
              today={today}
              onDay={play.seek}
              label={t('common:data.atlas.day')}
            />
          ) : null}
        </div>
      </header>

      {curve && status ? (
        <div className={styles.pair}>
          <figure className={styles.photo}>
            {photo ? <img src={photo} alt={sName} /> : null}
          </figure>
          <SeasonCountdown
            label={t(
              status.kind === 'next'
                ? 'reports:season.countdown.nextLabel'
                : 'reports:season.countdown.nowLabel',
              { species: sName }
            )}
            place={pName}
            curve={curve.curve}
            status={status}
            today={today}
          />
        </div>
      ) : null}

      {neighbours.length > 2 ? (
        <SeasonCalendar
          key={`${summary.continent}-${speciesKey}`}
          title={t('reports:season.places.title')}
          text={t('reports:season.places.text')}
          curves={neighbours}
          shown={PLACES}
          day={day}
          current={summary.id}
          nameOf={id => placeName(find(id)!)}
          hrefOf={id => seasonPage(id, speciesKey, language)}
        />
      ) : null}

      {place.data ? (
        <MushroomCalendar
          place={place.data}
          placeName={pName}
          speciesKey={speciesKey}
          today={today}
        />
      ) : null}

      {curve ? (
        <Behind
          curve={curve}
          place={place.data}
          placeId={summary.id}
          placeName={pName}
          speciesKey={speciesKey}
          speciesName={sName}
        />
      ) : null}
      <MoreReports after='seasons' />
    </article>
  );
}

/** What else the place has and when, on today's date. Apart from the page: it
 *  stands still while the day above plays. */
const MushroomCalendar = memo(function MushroomCalendar({
  place,
  placeName,
  speciesKey,
  today,
}: {
  place: AtlasPlace;
  placeName: string;
  speciesKey: string;
  today: number;
}) {
  const { t, i18n } = useTranslation('reports');
  const speciesName = useSpeciesName();
  // But for the ones hardly ever seen there.
  const curves = useMemo(
    () =>
      Object.entries(place.species).filter(
        ([, entry]) => entry.records >= RARE_RECORDS
      ),
    [place]
  );
  if (curves.length < 2) return null;
  return (
    <SeasonCalendar
      title={t('season.calendar.title')}
      text={t('season.calendar.text', { place: placeName })}
      curves={curves}
      day={today}
      current={speciesKey}
      nameOf={speciesName}
      hrefOf={key => seasonPage(place.id, key, i18n.language)}
    />
  );
});

function useSpeciesName() {
  const species = useSpeciesData();
  return (key: string) => species.find(s => s.id === key)?.name ?? key;
}

/** The choices, and what they come to in words. Apart from the page, like
 *  `Behind`: neither changes with the day that plays. */
const Words = memo(function Words({
  index,
  summary,
  speciesKey,
  curve,
  failed,
  today,
  open,
}: {
  index: AtlasIndex;
  summary: AtlasPlaceSummary;
  speciesKey: string;
  curve: AtlasCurve | undefined;
  /** The place's file, or its map's, did not load. */
  failed: boolean;
  today: number;
  open: (to: AtlasPlaceSummary, key: string | undefined) => void;
}) {
  const { t, i18n } = useTranslation(['common', 'reports']);
  const language = i18n.language;
  const placeName = usePlaceName();
  const speciesName = useSpeciesName();
  const continentId = CONTINENT_PLACE[summary.continent];
  const whole =
    summary.id === continentId
      ? undefined
      : index.places.find(p => p.id === continentId);
  // A country's page in its own language says "in der Schweiz".
  const local = localPlace(summary.id, language);
  const title = local
    ? t('common:data.atlas.titleIn', {
        species: speciesName(speciesKey),
        inPlace: local.inPlace,
      })
    : t('common:data.atlas.title', {
        species: speciesName(speciesKey),
        place: placeName(summary),
      });
  const say: Say = (key, vars) => t(`common:data.${key}`, vars);

  const nowLine = () => {
    if (!curve) return '';
    const now = curveAt(curve.curve, today);
    if (now >= IN_SEASON) return t('common:data.atlas.now');
    if (now >= SHOULDER)
      return curveAt(curve.curve, ((today + 14) % YEAR_DAYS) + 1) > now
        ? t('common:data.atlas.starting')
        : t('common:data.atlas.ending');
    return '';
  };

  const speciesOptions = summary.species
    .map(key => ({ key, label: speciesName(key) }))
    .sort((p, q) => p.label.localeCompare(q.label, language));

  return (
    <>
      <SEO
        title={curve ? atlasTitle(title, curve.curve, language, say) : title}
        alternates={seasonAlternates(
          summary.id,
          speciesKey,
          window.location.origin
        )}
        description={
          curve
            ? atlasDescription(title, curve, language, say)
            : t('common:data.atlas.subtitle')
        }
      />
      <div className={styles.picks}>
        <PlaceSelect
          places={index.places}
          value={summary.id}
          onSelect={to => open(to, speciesKey)}
        />
        <Select value={speciesKey} onValueChange={key => open(summary, key)}>
          <SelectTrigger aria-label={t('common:data.atlas.species')}>
            <SelectValue placeholder={t('common:data.atlas.species')} />
          </SelectTrigger>
          <SelectContent>
            {speciesOptions.map(s => (
              <SelectItem key={s.key} value={s.key}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <h1>{title}</h1>
      <p className={styles.lead}>
        {curve
          ? [...seasonSentences(curve.curve, language, say), nowLine()]
              .filter(Boolean)
              .join(' ')
          : failed
            ? t('common:data.atlas.unavailable')
            : ' '}
      </p>
      <p className={own.key}>
        <span aria-hidden='true' />
        {t('reports:season.front')}
      </p>
      {whole ? (
        <div className={styles.choices}>
          <button
            type='button'
            className={cn(own.back, 'focus-ring')}
            onClick={() => open(whole, speciesKey)}
          >
            <ArrowLeft aria-hidden='true' />
            {t('reports:season.whole', { place: placeName(whole) })}
          </button>
        </div>
      ) : null}
    </>
  );
});

/** Where the curve comes from, and on to the forecast. */
const Behind = memo(function Behind({
  curve,
  place,
  placeId,
  placeName,
  speciesKey,
  speciesName,
}: {
  curve: AtlasCurve;
  place: AtlasPlace | undefined;
  placeId: string;
  placeName: string;
  speciesKey: string;
  speciesName: string;
}) {
  const { t, i18n } = useTranslation(['common', 'reports']);
  const say: Say = (key, vars) => t(`common:data.${key}`, vars);
  return (
    <section className={styles.section}>
      <div className={styles.intro}>
        <h2>{t('reports:season.behind')}</h2>
      </div>
      <div className={cn(styles.body, 'flex flex-col gap-5')}>
        <p className='leading-relaxed'>
          {t('common:data.atlas.note', { species: speciesName })}{' '}
          {recordsSentence(curve.records, i18n.language, say)}
        </p>
        <PlaceScorecardLine placeId={placeId} placeName={placeName} />
        <div className='flex flex-wrap gap-3'>
          {place ? (
            <Button asChild>
              {/* Opens the map on this place, not where it was left. */}
              <Link
                to='/map'
                search={{
                  species: speciesKey,
                  ...mapView(
                    place.extent,
                    window.innerWidth,
                    window.innerHeight
                  ),
                }}
              >
                {t('common:data.atlas.forecast')}
                <ArrowRight />
              </Link>
            </Button>
          ) : null}
          <Button asChild variant='outline'>
            <Link
              to={localizedPath(
                `/species/${speciesKey}/`,
                indexedLanguage(i18n.language)
              )}
            >
              {t('common:data.atlas.guide', { species: speciesName })}
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
});

/** The season's days on a year-wide track; one over New Year is two pieces. */
function spanPieces([from, to]: DaySpan): [number, number][] {
  return from <= to
    ? [[from, to]]
    : [
        [from, YEAR_DAYS],
        [1, to],
      ];
}

/** Main seasons under one another, the earliest first, with a day running
 *  through them all: one mushroom place by place, or one place's mushrooms. */
function SeasonCalendar({
  title,
  text,
  curves,
  shown = Infinity,
  day,
  current,
  nameOf,
  hrefOf,
}: {
  title: string;
  text: string;
  curves: [string, AtlasCurve][];
  /** Rows before "Show all". */
  shown?: number;
  day: number;
  current: string;
  nameOf: (id: string) => string;
  hrefOf: (id: string) => string;
}) {
  const { t } = useTranslation('reports');
  const words = useDayWords();
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    // The best known first; the one the map is on always among them.
    const listed = all
      ? curves
      : [...curves]
          .sort(
            ([a, x], [b, y]) =>
              Number(b === current) - Number(a === current) ||
              y.records - x.records
          )
          .slice(0, shown);
    return seasonRows(listed).rows;
  }, [curves, all, current, shown]);

  return (
    <section className={cn(styles.section, own.later)}>
      <div className={styles.intro}>
        <h2>{title}</h2>
        <p>{text}</p>
        {curves.length > shown ? (
          <Button variant='outline' onClick={() => setAll(was => !was)}>
            {all
              ? t('season.places.fewer')
              : t('season.places.all', { count: curves.length })}
          </Button>
        ) : null}
      </div>
      <div className={cn(styles.body, own.calendar)}>
        <ul>
          {rows.map(row => {
            const on = row.spans.some(([from, to]) =>
              from <= to ? day >= from && day <= to : day >= from || day <= to
            );
            return (
              <SeasonRow
                key={row.id}
                href={hrefOf(row.id)}
                name={nameOf(row.id)}
                spans={row.spans}
                current={row.id === current}
                on={on}
              />
            );
          })}
        </ul>
        <div className={own.months} aria-hidden='true'>
          <span className={own.cursor} style={{ left: at(day) }} />
          {Array.from({ length: 12 }, (_, m) => (
            <span key={m}>{words.letter(m)}</span>
          ))}
        </div>
      </div>
    </section>
  );
}

const at = (day: number) => `${((day - 1) / YEAR_DAYS) * 100}%`;

const SeasonRow = memo(function SeasonRow({
  href,
  name,
  spans,
  current,
  on,
}: {
  href: string;
  name: string;
  spans: DaySpan[];
  current: boolean;
  /** In season on the calendar's day. */
  on: boolean;
}) {
  const words = useDayWords();
  return (
    <li>
      <Link
        to={href}
        aria-current={current ? 'true' : undefined}
        className={cn(own.placeRow, on && own.on, 'focus-ring')}
      >
        <span>{name}</span>
        <span className={own.track} aria-hidden='true'>
          {spans.flatMap(spanPieces).map(([from, to]) => (
            <span
              key={from}
              style={{
                left: at(from),
                width: `${((to - from + 1) / YEAR_DAYS) * 100}%`,
              }}
            />
          ))}
        </span>
        <span className='sr-only'>
          {spans
            .map(
              ([from, to]) => `${words.dayLong(from)} – ${words.dayLong(to)}`
            )
            .join(', ')}
        </span>
      </Link>
    </li>
  );
});
