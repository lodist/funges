import { memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import SEO from '@/components/SEO';
import { CountUp } from '@/components/data/CountUp';
import { DataHeader } from '@/components/data/DataHeader';
import { DayStrip } from '@/components/data/DayStrip';
import { MoreReports } from '@/components/data/MoreReports';
import { RegionMap } from '@/components/data/RegionMap';
import { WeatherLanes } from '@/components/data/WeatherLanes';
import { usePlay } from '@/components/data/use-play';
import { useAtlasPlace } from '@/components/data/use-atlas';
import { useWordsWidth } from '@/components/data/use-words-width';
import styles from '@/components/data/Report.module.scss';
import own from './DataPage.module.scss';
import { SegmentedControl } from '@/components/SegmentedControl';
import { Button } from '@/components/ui/button';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { useSpeciesData } from '@/data/species';
import {
  FLUSH_DAYS,
  SOAKING_MM,
  type Verdict,
  describeConditions,
  topSpecies,
} from '@/lib/conditions';
import {
  ALL_ZONE,
  type ForagingDataset,
  type ForagingRow,
  type RegionId,
  formatZoneLabel,
  loadForagingDataset,
} from '@/lib/data';
import { MapPin, Pause, Play, X } from '@/lib/icons';
import {
  READINGS,
  READING_STOPS,
  type Reading,
  SHEETS,
  readingColour,
} from '@/lib/region-map';
import { speciesPage } from '@/lib/seo-pages';
import { unitIn } from '@/lib/units';
import { cn, getSpeciesImage } from '@/lib/utils';
import { ZONE_SHAPES } from '@/lib/zone-shapes';
import { Route as DataRoute } from '@/routes/data';

const REGIONS: RegionId[] = ['NE', 'SE', 'RU', 'USW', 'USE', 'ANZ'];
const WINDOWS = [7, 14, 30, 90, 365] as const;
type Window = (typeof WINDOWS)[number];
/** One run through the days on show, whatever their number. */
const PLAY_SECONDS = 9;
const TOP = 6;
/** The rail behind the days since a soaking rain. */
const RAIL_DAYS = 21;
const UNITS: Record<Reading, string> = {
  rain: ' mm',
  temperature: '°',
  humidity: ' %',
};
/** A score that moves less than this over the forecast days is steady. */
const STEADY = 0.5;

/** A date as the visitor's calendar has it, YYYY-MM-DD. */
const localToday = () => new Date().toLocaleDateString('en-CA');

export default function DataPage() {
  const { t } = useTranslation(['reports', 'common']);
  const [dataset, setDataset] = useState<ForagingDataset | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadForagingDataset().then(
      data => live && setDataset(data),
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className='container mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:py-8'>
      <SEO
        title={t('common:data.seoTitle')}
        description={t('common:data.seoDescription')}
      />
      <DataHeader active='conditions' />
      {dataset ? (
        <Report dataset={dataset} />
      ) : failed ? (
        <p className='text-muted-foreground'>{t('common:data.loadFailed')}</p>
      ) : (
        <SkeletonGroup>
          <Skeleton className='h-160 w-full rounded-card' />
        </SkeletonGroup>
      )}
    </div>
  );
}

function Report({ dataset }: { dataset: ForagingDataset }) {
  const { t, i18n } = useTranslation(['reports', 'common']);
  const language = i18n.resolvedLanguage ?? i18n.language;
  const speciesData = useSpeciesData();
  const { region: asked } = DataRoute.useSearch();
  const [region, setRegion] = useState<RegionId>(asked ?? 'NE');
  const [zone, setZone] = useState('');
  const [days, setDays] = useState<Window>(30);
  const [reading, setReading] = useState<Reading>('rain');
  const [words, inset] = useWordsWidth();

  const data = dataset.regions[region];
  const sheet = SHEETS[region];
  const land = useAtlasPlace(sheet.land);

  const regionName = t(`common:data.regions.${region}`);
  const zoneName = (id: string) =>
    t(`common:data.zones.${id}`, { defaultValue: formatZoneLabel(id) });
  const place = zone ? zoneName(zone) : regionName;

  // The dataset runs a few days past today: what was, and what is forecast.
  const { rows, today, byDay } = useMemo(() => {
    const date = localToday();
    const mine = (data?.data ?? []).filter(r => r.zone === (zone || ALL_ZONE));
    const past = mine.filter(r => r.date <= date).slice(-days);
    const shown = [...past, ...mine.filter(r => r.date > date)];
    const first = shown[0]?.date ?? date;
    const map = new Map<string, Map<string, ForagingRow>>();
    for (const row of data?.data ?? []) {
      if (row.date < first || row.zone === ALL_ZONE) continue;
      if (!map.has(row.date)) map.set(row.date, new Map());
      map.get(row.date)!.set(row.zone, row);
    }
    return { rows: shown, today: Math.max(0, past.length - 1), byDay: map };
  }, [data, zone, days]);

  const play = usePlay({
    first: 0,
    last: Math.max(0, rows.length - 1),
    rest: today,
    seconds: PLAY_SECONDS,
    ready: rows.length > 0,
  });
  const day = play.value;
  const row = rows[day] as ForagingRow | undefined;

  const { history, ahead } = useMemo(() => {
    const date = localToday();
    const mine = (data?.data ?? []).filter(r => r.zone === (zone || ALL_ZONE));
    return {
      history: mine.filter(r => r.date <= date),
      ahead: mine.filter(r => r.date > date),
    };
  }, [data, zone]);
  const now = history[history.length - 1] as ForagingRow | undefined;
  const top = useMemo(
    () => topSpecies(now, speciesData, TOP),
    [now, speciesData]
  );

  const conditions = useMemo(
    () =>
      describeConditions({
        history,
        forecast: ahead,
        days,
        spread: data?.spread?.[zone || ALL_ZONE],
        location: zone ? `${place} (${regionName})` : regionName,
        language,
        top,
        scores: topSpecies(now, speciesData, Infinity).map(s => s.score),
        // The keys are built from the figures, so they can't be typed.
        say: (key, vars) =>
          t(`common:data.narrative.${key}` as 'common:data.narrative.today', {
            ...vars,
          }) as string,
      }),
    [
      history,
      ahead,
      days,
      data,
      zone,
      place,
      regionName,
      language,
      top,
      now,
      speciesData,
      t,
    ]
  );

  // One for all the days: the strip, the lanes and their table name each.
  const dayLabel = useMemo(() => {
    const words = new Intl.DateTimeFormat(language, {
      weekday: days <= 30 ? 'short' : undefined,
      day: 'numeric',
      month: 'short',
    });
    return (r: ForagingRow) => words.format(new Date(`${r.date}T12:00:00`));
  }, [language, days]);
  const figure = (value: number, digits = 0) =>
    value.toLocaleString(language, { maximumFractionDigits: digits });
  const unit = unitIn(UNITS[reading], language);
  const readingWords = (value: number) =>
    `${figure(value, reading === 'rain' && value < 10 ? 1 : 0)}${unit}`;

  const pickRegion = (id: RegionId) => {
    setRegion(id);
    setZone('');
  };
  const stops = READING_STOPS[reading];
  const lead = top[0];
  // A mushroom for the photograph while any scores at all.
  const pictured = top.find(s => s.category === 'mushroom') ?? lead;
  const photo = pictured && getSpeciesImage(pictured.id);

  return (
    <article className={styles.report}>
      <header className={styles.scene} ref={play.stage}>
        <div className={styles.words} ref={words}>
          <div
            className={styles.choices}
            role='group'
            aria-label={t('now.region')}
          >
            {REGIONS.filter(id => dataset.regions[id]).map(id => (
              <button
                key={id}
                type='button'
                className='focus-ring'
                aria-pressed={id === region}
                onClick={() => pickRegion(id)}
              >
                {t(`common:data.regions.${id}`)}
              </button>
            ))}
          </div>
          <h1>
            {conditions
              ? t(`now.verdict.${conditions.verdict}`)
              : t('now.noData')}
          </h1>
          {conditions ? <p className={styles.lead}>{conditions.lead}</p> : null}
          <p className={own.zone}>
            <MapPin aria-hidden='true' />
            {zone ? (
              <button
                type='button'
                className='focus-ring'
                onClick={() => setZone('')}
                aria-label={t('now.clearZone', { place })}
              >
                {place}
                <X aria-hidden='true' />
              </button>
            ) : (
              t('now.pickZone')
            )}
          </p>
        </div>

        {data ? (
          <RegionMap
            className={styles.stage}
            sheet={sheet}
            land={land.data?.land ?? []}
            zones={ZONE_SHAPES[region]}
            rows={byDay.get(row?.date ?? '') ?? new Map()}
            reading={reading}
            selected={zone}
            onSelect={id => setZone(was => (was === id ? '' : id))}
            label={t('now.map', { place: regionName })}
            valueLabel={readingWords}
            zoneLabel={zoneName}
            insetLeft={inset}
          />
        ) : null}

        <div className={own.legend}>
          <div
            className={styles.choices}
            role='group'
            aria-label={t('now.reading')}
          >
            {READINGS.map(id => (
              <button
                key={id}
                type='button'
                className='focus-ring'
                aria-pressed={id === reading}
                onClick={() => setReading(id)}
              >
                {t(`now.lanes.${id}`)}
              </button>
            ))}
          </div>
          <p className={own.key}>
            <span>{`${figure(stops[0])}${unit}`}</span>
            <span
              aria-hidden='true'
              style={{
                background: `linear-gradient(90deg, ${Array.from(
                  { length: 9 },
                  (_, i) =>
                    readingColour(
                      reading,
                      stops[0] + ((stops[stops.length - 1] - stops[0]) * i) / 8
                    )
                ).join(', ')})`,
              }}
            />
            <span>{`${figure(stops[stops.length - 1])}${unit}`}</span>
          </p>
        </div>

        {rows.length ? (
          <div className={cn(styles.strip, own.strip)}>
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
            <p className={own.date}>
              <strong>{row ? dayLabel(row) : ''}</strong>
              <span>
                {day > today
                  ? t('now.forecast')
                  : row?.precip_mm != null && row.temp_avg != null
                    ? `${figure(row.precip_mm, 1)}${unitIn(' mm', language)}, ${figure(row.temp_avg)}°`
                    : ''}
              </span>
            </p>
            <DayStrip
              rows={rows}
              day={day}
              today={today}
              onDay={play.seek}
              label={t('now.day')}
              dayLabel={dayLabel}
              todayLabel={t('now.today')}
            />
          </div>
        ) : null}
      </header>

      {conditions ? (
        <>
          <div className={styles.pair}>
            <figure className={styles.photo}>
              {photo ? <img src={photo} alt={pictured.name} /> : null}
            </figure>
            <Soaked
              days={conditions.soakedDaysAgo}
              verdict={conditions.verdict}
              place={place}
            />
          </div>

          {top.length ? (
            <section className={styles.section}>
              <div className={styles.intro}>
                <h2>{t('now.top.title')}</h2>
                <p>{t('now.top.text', { place })}</p>
                <Button asChild variant='outline'>
                  <Link to='/map' search={{ species: lead.id }}>
                    {t('now.top.map', { species: lead.name })}
                  </Link>
                </Button>
              </div>
              <div className={styles.body}>
                <TopSpecies now={now} ahead={ahead} top={top} />
              </div>
            </section>
          ) : null}

          <section className={styles.section}>
            <div className={styles.intro}>
              <h2>
                {conditions.days >= 365
                  ? t('now.lanes.titleYear')
                  : t('now.lanes.title', { count: conditions.days })}
              </h2>
              <SegmentedControl
                label={t('common:data.timeRange')}
                options={WINDOWS.map(value => ({
                  value,
                  label: t(`now.windows.${value}`),
                }))}
                value={days}
                onChange={value => {
                  setDays(value);
                  play.restart(0);
                }}
              />
              <ul className={styles.sentences}>
                {conditions.sentences.map(sentence => (
                  <li key={sentence}>{sentence}</li>
                ))}
              </ul>
            </div>
            <div className={styles.body}>
              <WeatherLanes
                rows={rows}
                day={day}
                today={today}
                onDay={play.seek}
                dayLabel={dayLabel}
              />
            </div>
          </section>
        </>
      ) : null}
      <MoreReports after='conditions' />
    </article>
  );
}

/** Days since the ground was last soaked, against the days mushrooms tend to
 *  take to follow. */
const Soaked = memo(function Soaked({
  days,
  verdict,
  place,
}: {
  days: number | null;
  verdict: Verdict;
  place: string;
}) {
  const { t } = useTranslation('reports');
  const [from, to] = FLUSH_DAYS;
  const at = (day: number) =>
    `${(Math.min(day, RAIL_DAYS) / RAIL_DAYS) * 100}%`;
  // Rain alone brings nothing up in the cold or the heat.
  const when =
    verdict === 'freezing' || verdict === 'tooCool'
      ? 'cold'
      : verdict === 'tooWarm' || verdict === 'tooHot'
        ? 'hot'
        : days === null || days > to
          ? 'late'
          : days < from
            ? 'early'
            : 'flush';
  return (
    <section className={styles.sand}>
      <p className={styles.label}>{t('now.soaked.label')}</p>
      <p className={styles.number}>
        {days === null ? (
          <span className={styles.words2}>{t('now.soaked.none')}</span>
        ) : days === 0 ? (
          <span className={styles.words2}>{t('now.soaked.today')}</span>
        ) : (
          <>
            <CountUp value={days} />
            <span className={styles.unit}>
              {t('now.soaked.days', { count: days })}
            </span>
          </>
        )}
      </p>
      {days === null ? null : (
        <div className={styles.rail} aria-hidden='true'>
          <span
            className={styles.railWindowLabel}
            style={{ left: at((from + to) / 2) }}
          >
            {t('now.soaked.window')}
          </span>
          <span className={styles.railLine} />
          <span
            className={styles.railWindow}
            style={{ left: at(from), width: at(to - from) }}
          />
          <span
            key={days}
            className={styles.railDot}
            style={{ left: at(days) }}
          />
          <span className={styles.railEnd}>{t('now.soaked.rain')}</span>
          <span className={styles.railEnd}>
            {t('now.soaked.weeks', { count: RAIL_DAYS / 7 })}
          </span>
        </div>
      )}
      <p>
        {t(`now.soaked.${when}`, { from, to })}{' '}
        {t('now.soaked.measure', { mm: SOAKING_MM, place })}
      </p>
    </section>
  );
});

/** Today's best, each with its score today and over the forecast days. */
const TopSpecies = memo(function TopSpecies({
  now,
  ahead,
  top,
}: {
  now: ForagingRow | undefined;
  ahead: ForagingRow[];
  top: ReturnType<typeof topSpecies>;
}) {
  const { t, i18n } = useTranslation('reports');
  const language = i18n.resolvedLanguage ?? i18n.language;
  const days = now ? [now, ...ahead.filter(r => r.scores)] : [];
  const weekday = new Intl.DateTimeFormat(language, { weekday: 'short' });
  const dayLabel = (r: ForagingRow) =>
    r === now ? t('now.today') : weekday.format(new Date(`${r.date}T12:00:00`));
  return (
    <>
      <ul className={styles.rows}>
        {top.map(species => {
          const scores = days.map(d => d.scores?.[species.id] ?? 0);
          const change = scores[scores.length - 1] - scores[0];
          const trend =
            change >= STEADY
              ? 'rising'
              : change <= -STEADY
                ? 'falling'
                : 'steady';
          return (
            <li key={species.id}>
              <a
                className={cn(styles.row, 'focus-ring')}
                href={speciesPage(species.id, language)}
              >
                <img
                  src={getSpeciesImage(species.id) ?? ''}
                  alt=''
                  loading='lazy'
                />
                <div className={styles.rowBody}>
                  <div className={styles.rowHead}>
                    <span>{species.name}</span>
                    <span className='text-sm'>
                      <strong className='tabular-nums'>
                        {species.score.toLocaleString(language, {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}
                      </strong>
                      {scores.length > 1 ? (
                        <span className='text-muted-foreground'>
                          {`, ${t(`now.top.${trend}`)}`}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <div className={styles.days} aria-hidden='true'>
                    {scores.map((score, i) => (
                      <span key={days[i].date}>
                        <span
                          style={{
                            height: `${Math.max(3, score * 10)}%`,
                            animationDelay: `${(i * 0.05).toFixed(2)}s`,
                          }}
                        />
                      </span>
                    ))}
                  </div>
                </div>
              </a>
            </li>
          );
        })}
      </ul>
      <div className={cn(styles.dayNames, 'mt-1.5')} aria-hidden='true'>
        {days.map(d => (
          <span key={d.date}>{dayLabel(d)}</span>
        ))}
      </div>
    </>
  );
});
