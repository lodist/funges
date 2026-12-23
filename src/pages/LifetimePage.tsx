import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import SEO from '@/components/SEO';
import { DataTabs } from '@/components/DataTabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { SeasonCredit, SeasonLoop } from '@/components/SeasonLoop';
import { useSpeciesData } from '@/data/species';
import { searchTowns, type Town } from '@/lib/huerta-api';
import {
  FIRST_YEAR,
  LAST_YEAR,
  NOW,
  ON_TIME_DAYS,
  birthDecade,
  decadeLabel,
  fetchTile,
  findTown,
  frostAnomaly,
  frostSince,
  heroRow,
  mushroomRows,
  mushroomSummary,
  mushroomVerdict,
  onTime,
  ordinal,
  roundDays,
  sinceRows,
  springRows,
  tileOf,
  verdict,
  windowYears,
  type Anomaly,
  type LifetimeTile,
  type LifetimeTown,
  type PlantEvent,
  type SinceRow,
} from '@/lib/lifetime';
import { cn, getSpeciesImage } from '@/lib/utils';
import styles from './LifetimePage.module.scss';

type Moment = PlantEvent | 'frost';
interface Asked {
  name: string;
  lat: number;
  lon: number;
  year: number;
}

const base = import.meta.env.BASE_URL;
const PHOTOS: Record<Moment, string> = {
  hazel: `${base}lifetime/hazel-catkins.webp`,
  cherry: `${base}landing/spectacle-cherry_blossom.webp`,
  chestnut: `${base}lifetime/horse-chestnut-leafout.webp`,
  elder: getSpeciesImage('elderflower') ?? '',
  lilacLeaf: `${base}lifetime/lilac-leafout.webp`,
  lilac: `${base}lifetime/lilac-flowering.webp`,
  honeysuckle: `${base}lifetime/honeysuckle-flowering.webp`,
  frost: `${base}lifetime/frosted-blossom.webp`,
};

type Kind = 'late' | 'early' | 'onTime';
const kindOf = (days: number): Kind =>
  onTime(days) ? 'onTime' : days > 0 ? 'late' : 'early';
const KIND_CLASS: Record<Kind, string> = {
  late: styles.late,
  early: styles.early,
  onTime: styles.usual,
};
/** Days either side of usual that a track reaches: four weeks, or more. */
const reachOf = (days: number[]) =>
  7 * Math.max(4, Math.ceil(Math.max(...days.map(Math.abs)) / 7));
/** The since-then calendar: January to June. */
const CALENDAR_DAYS = 181;
const MONTH_STARTS = [1, 32, 60, 91, 121, 152, 182];

/** A day of the year in the page's language: "6 Mar". */
const dayWords = (day: number, language: string) =>
  new Date(Date.UTC(2021, 0, Math.round(day))).toLocaleDateString(language, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
const monthWords = (month: number, language: string) =>
  new Date(Date.UTC(2021, month, 1)).toLocaleDateString(language, {
    month: 'short',
    timeZone: 'UTC',
  });
const calendarAt = (day: number) =>
  Math.min(100, Math.max(0, ((day - 1) / CALENDAR_DAYS) * 100));

export default function LifetimePage() {
  const { t } = useTranslation('lifetime');
  const search = useSearch({ from: '/data_/since-you-were-born' });
  const asked: Asked | null =
    search.town !== undefined &&
    search.lat !== undefined &&
    search.lon !== undefined &&
    search.year !== undefined &&
    Number.isInteger(search.year) &&
    search.year >= FIRST_YEAR &&
    search.year <= LAST_YEAR
      ? {
          name: search.town,
          lat: search.lat,
          lon: search.lon,
          year: search.year,
        }
      : null;

  const tile = useQuery({
    queryKey: ['lifetime', ...(asked ? tileOf(asked.lat, asked.lon) : [])],
    queryFn: () => fetchTile(asked!.lat, asked!.lon),
    enabled: asked !== null,
    staleTime: Infinity,
  });
  const data = tile.data;
  const town = asked && data ? findTown(data, asked.lat, asked.lon) : null;
  const rows = town && asked ? springRows(town, asked.year) : [];
  const found = asked !== null && data && town !== null && rows.length > 0;

  return (
    <div className='container mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8'>
      <SEO title={t('seoTitle')} description={t('seoDescription')} />
      <div>
        {/* The page's heading is the story's below; this names the section,
            in the headings' face like the Data page's own h1. */}
        <p className='font-display text-3xl leading-tight font-semibold text-balance text-foreground sm:text-4xl'>
          {t('sidebar:data', { defaultValue: 'Data' })}
        </p>
        <p className='mt-3 text-lg text-muted-foreground'>{t('subtitle')}</p>
      </div>
      <DataTabs active='lifetime' />

      <article className={styles.story}>
        {/* The question on the deep green, the year on one road beside it.
            The answer takes the question's place. */}
        <header className={styles.head}>
          <div className={styles.panel}>
            <p className={styles.eyebrow}>{t('eyebrow')}</p>
            <h1>{found ? t(`verdict.${verdict(rows)}`) : t('title')}</h1>
            {asked ? null : (
              <p className={styles.hint}>
                {t('intro', { from: FIRST_YEAR, to: LAST_YEAR })}
              </p>
            )}
            <LifetimeForm
              key={JSON.stringify(search)}
              asked={asked}
              year={search.year}
            />
          </div>
          <SeasonLoop className={styles.seasons} />
        </header>
        {!asked ? null : tile.isPending ? (
          <SkeletonGroup className='flex flex-col gap-4 p-6'>
            <Skeleton className='h-52 w-full' />
            <Skeleton className='h-6 w-2/3' />
            <Skeleton className='h-6 w-1/2' />
          </SkeletonGroup>
        ) : tile.isError ? (
          <p className={styles.section}>{t('failed')}</p>
        ) : found ? (
          <Story tile={data} town={town} asked={asked} rows={rows} />
        ) : (
          <p className={styles.section}>{t('notCovered')}</p>
        )}
      </article>
      <SeasonCredit className='mt-4' />
    </div>
  );
}

/** The town, picked from the app's town list, and the year. */
function LifetimeForm({
  asked,
  year: askedYear,
}: {
  asked: Asked | null;
  year?: number;
}) {
  const { t } = useTranslation('lifetime');
  const navigate = useNavigate();
  const [query, setQuery] = useState(asked?.name ?? '');
  const [chosen, setChosen] = useState<Pick<
    Town,
    'name' | 'lat' | 'lon'
  > | null>(asked);
  const [year, setYear] = useState(askedYear ? String(askedYear) : '');
  const [towns, setTowns] = useState<Town[]>([]);
  // The query the shown towns answer: "no town" only once its search is done.
  const [answered, setAnswered] = useState('');
  const [searchFailed, setSearchFailed] = useState(false);
  const [problem, setProblem] = useState<'pickTown' | 'yearRange' | null>(null);

  useEffect(() => {
    if (chosen) return;
    let current = true;
    searchTowns(query).then(
      list => {
        if (!current) return;
        setTowns(list);
        setAnswered(query);
        setSearchFailed(false);
      },
      () => {
        if (!current) return;
        setTowns([]);
        setAnswered(query);
        setSearchFailed(true);
      }
    );
    return () => {
      current = false;
    };
  }, [query, chosen]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const born = Number(year);
    if (!chosen) return setProblem('pickTown');
    if (!Number.isInteger(born) || born < FIRST_YEAR || born > LAST_YEAR)
      return setProblem('yearRange');
    void navigate({
      to: '/data/since-you-were-born',
      search: {
        town: chosen.name,
        lat: chosen.lat,
        lon: chosen.lon,
        year: born,
      },
    });
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <div className={styles.fields}>
        <div className={styles.field}>
          <label htmlFor='lifetime-town'>{t('form.town')}</label>
          <Input
            id='lifetime-town'
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              setChosen(null);
              setProblem(null);
            }}
            placeholder={t('form.townPlaceholder')}
            autoComplete='off'
          />
        </div>
        <div className={styles.field}>
          <label htmlFor='lifetime-year'>{t('form.year')}</label>
          <Input
            id='lifetime-year'
            value={year}
            onChange={event => {
              setYear(event.target.value.replace(/\D/g, '').slice(0, 4));
              setProblem(null);
            }}
            inputMode='numeric'
            autoComplete='off'
            placeholder={String(1985)}
          />
        </div>
      </div>
      {!chosen && towns.length > 0 ? (
        <ul className={styles.towns}>
          {towns.map(town => (
            <li key={`${town.name}_${town.lat}_${town.lon}`}>
              <button
                type='button'
                className='focus-ring'
                onClick={() => {
                  setChosen(town);
                  setQuery(town.name);
                  setTowns([]);
                  setProblem(null);
                }}
              >
                <span className='min-w-0 truncate'>{town.name}</span>
                <small>
                  {[town.province, town.country].filter(Boolean).join(', ')}
                </small>
              </button>
            </li>
          ))}
        </ul>
      ) : !chosen && answered === query && searchFailed ? (
        <p className={styles.problem}>{t('form.searchFailed')}</p>
      ) : !chosen && answered === query && query.trim().length >= 3 ? (
        <p className={styles.problem}>{t('form.noTown')}</p>
      ) : null}
      {problem ? (
        <p className={styles.problem} role='alert'>
          {problem === 'yearRange'
            ? t('form.yearRange', { from: FIRST_YEAR, to: LAST_YEAR })
            : t('form.pickTown')}
        </p>
      ) : null}
      <Button type='submit' size='lg' className='w-full'>
        {t('form.submit')}
      </Button>
    </form>
  );
}

function Story({
  tile,
  town,
  asked,
  rows,
}: {
  tile: LifetimeTile;
  town: LifetimeTown;
  asked: Asked;
  rows: ReturnType<typeof springRows>;
}) {
  const { t, i18n } = useTranslation('lifetime');
  const language = i18n.language;
  const species = useSpeciesData();
  const { name, year } = asked;
  const [from, to] = windowYears(year);
  const hero = heroRow(rows);
  const frost = frostAnomaly(town.f, year);
  const moments: (Anomaly & { event: Moment })[] = frost
    ? [...rows, { event: 'frost', ...frost }]
    : rows;
  const reach = reachOf(moments.map(m => m.days));
  const mushrooms = mushroomRows(tile, town, year);
  const since = sinceRows(town, year);
  const sinceDays = since.rows.length
    ? since.rows.reduce((s, r) => s + r.days, 0) / since.rows.length
    : 0;
  const sinceWay =
    sinceDays < -ON_TIME_DAYS
      ? 'Earlier'
      : sinceDays > ON_TIME_DAYS
        ? 'Later'
        : 'Same';
  const frostShift = frostSince(town, year);
  const then = decadeLabel(birthDecade(year));
  const now = decadeLabel(NOW);

  const rowWords = (days: number) => {
    const kind = kindOf(days);
    return kind === 'onTime'
      ? t('row.onTime')
      : t(`row.${kind}`, { count: Math.abs(roundDays(days)) });
  };
  const shiftWords = (days: number, about: boolean) => {
    const n = Math.abs(Math.round(days));
    if (n <= ON_TIME_DAYS) return t('since.noChange');
    if (!about && n >= 27 && n <= 34)
      return t(days < 0 ? 'since.monthEarlier' : 'since.monthLater');
    const way = days < 0 ? 'Earlier' : 'Later';
    return t(about ? `since.about${way}` : `since.${way.toLowerCase()}By`, {
      count: n,
    });
  };
  const frostTitle = !frostShift
    ? null
    : sinceWay === 'Earlier' && frostShift.days > -ON_TIME_DAYS
      ? 'contrast'
      : kindOf(frostShift.days) === 'onTime'
        ? 'same'
        : frostShift.days > 0
          ? 'later'
          : 'earlier';

  return (
    <>
      <Hero row={hero} name={name} year={year} />

      <section className={styles.section}>
        <div className={styles.intro}>
          <h2>{t('spring.title', { year })}</h2>
          <p>{t('spring.lead', { from, to })}</p>
        </div>
        <div className={styles.body}>
          <div className={styles.legend} aria-hidden='true'>
            <span>{t('spring.earlier')}</span>
            <span>{t('spring.usual')}</span>
            <span>{t('spring.later')}</span>
          </div>
          <ul className={styles.rows}>
            {moments.map(m => (
              <TrackRow
                key={m.event}
                event={m.event}
                days={m.days}
                reach={reach}
                words={rowWords(m.days)}
              />
            ))}
          </ul>
        </div>
      </section>

      {mushrooms.length > 0 ? (
        <section className={styles.section}>
          <div className={styles.intro}>
            <h2>{t('mushrooms.title', { year })}</h2>
            <p>
              {`${t(`mushrooms.${mushroomSummary(mushrooms)}`)} ${t('mushrooms.lead', { town: name, from, to })}`}
            </p>
          </div>
          <div className={styles.body}>
            <ul className={styles.rows}>
              {mushrooms.map(row => {
                const v = mushroomVerdict(row);
                const tone =
                  v.kind === 'best'
                    ? styles.good
                    : v.kind === 'worst'
                      ? styles.early
                      : styles.usual;
                return (
                  <li key={row.species} className={styles.row}>
                    <img
                      src={getSpeciesImage(row.species) ?? ''}
                      alt=''
                      loading='lazy'
                    />
                    <div className={styles.rowBody}>
                      <div className={styles.rowHead}>
                        <span>
                          {species.find(s => s.id === row.species)?.name ??
                            row.species}
                        </span>
                        <span className={tone}>
                          {v.kind === 'ordinary'
                            ? t('mushrooms.ordinaryYear')
                            : v.place === 1
                              ? t(`mushrooms.${v.kind}1`, { years: v.years })
                              : t(`mushrooms.${v.kind}N`, {
                                  rank: ordinal(v.place, language),
                                  years: v.years,
                                })}
                        </span>
                      </div>
                      <div
                        className={cn(styles.years, tone)}
                        aria-hidden='true'
                      >
                        {row.years.map((y, i) => (
                          <span
                            key={y.year}
                            className={cn(
                              styles.year,
                              y.year === year && styles.birth
                            )}
                          >
                            <span
                              className={
                                y.bar >= 0 ? styles.yearUp : styles.yearDown
                              }
                              style={{
                                height: `${Math.abs(y.bar) * 1.25}rem`,
                                animationDelay: `${(0.3 + i * 0.01).toFixed(2)}s`,
                              }}
                            />
                          </span>
                        ))}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className={styles.axis} aria-hidden='true'>
              {year - from >= 5 ? (
                <span style={{ left: 0 }}>{from}</span>
              ) : null}
              <span
                className={styles.axisBirth}
                style={{
                  left: `${((year - from + 0.5) / (to - from + 1)) * 100}%`,
                }}
              >
                {year}
              </span>
              {to - year >= 5 ? <span style={{ right: 0 }}>{to}</span> : null}
            </div>
          </div>
        </section>
      ) : null}

      {since.rows.length > 0 ? (
        <section className={styles.section}>
          <div className={styles.intro}>
            <h2>{t(`since.title${sinceWay}`)}</h2>
            <p>
              {since.from === 'records'
                ? t('since.records', {
                    town: name,
                    count: Math.max(...since.rows.map(r => r.count ?? 0)),
                    then,
                    now,
                  })
                : t('since.weather', { then, now })}
            </p>
          </div>
          <div className={styles.body}>
            {since.from === 'records' ? (
              <>
                <div className={styles.key} aria-hidden='true'>
                  <span>
                    <span className={styles.hollow} />
                    {then}
                  </span>
                  <span className={KIND_CLASS[kindOf(sinceDays)]}>
                    <span className={styles.filled} />
                    {now}
                  </span>
                </div>
                <div className={styles.months} aria-hidden='true'>
                  {MONTH_STARTS.slice(0, -1).map((day, m) => (
                    <span
                      key={day}
                      style={{
                        left: `${calendarAt((day + MONTH_STARTS[m + 1]) / 2)}%`,
                      }}
                    >
                      {monthWords(m, language)}
                    </span>
                  ))}
                </div>
                <ul className={styles.rows}>
                  {since.rows.map(r => (
                    <CalendarRow
                      key={r.event}
                      row={r}
                      language={language}
                      words={shiftWords(r.days, false)}
                    />
                  ))}
                </ul>
              </>
            ) : (
              <ul className={styles.rows}>
                {since.rows.map(r => (
                  <TrackRow
                    key={r.event}
                    event={r.event}
                    days={r.days}
                    reach={reachOf(since.rows.map(s => s.days))}
                    words={shiftWords(r.days, true)}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : null}

      {frostShift && frostTitle ? (
        <div className={cn(styles.pair, styles.flip)}>
          <figure className={styles.photo}>
            <img src={PHOTOS.frost} alt={t('photos.frost')} loading='lazy' />
          </figure>
          <section className={styles.frost}>
            <p>
              {/* One sentence a line: "The flowers come earlier. / The frost doesn't." */}
              {t(`frost.${frostTitle}`)
                .split(/(?<=[.!?])\s+/)
                .map(sentence => (
                  <span key={sentence} className='block'>
                    {sentence}
                  </span>
                ))}
            </p>
            <p>
              {kindOf(frostShift.days) === 'onTime'
                ? t('frost.textSame', {
                    town: name,
                    then,
                    stations: frostShift.count,
                  })
                : t(
                    frostShift.days > 0
                      ? 'frost.textLater'
                      : 'frost.textEarlier',
                    {
                      town: name,
                      count: Math.abs(roundDays(frostShift.days)),
                      then,
                      stations: frostShift.count,
                    }
                  )}
            </p>
          </section>
        </div>
      ) : null}

      <footer className={styles.sources}>
        <p>{t('sources.title')}</p>
        <p>
          {t('sources.spring', { year, from, to })}
          {mushrooms.length > 0 ? ` ${t('sources.mushrooms')}` : null}
        </p>
        {town.k === 'US' ? <p>{t('sources.lilacs')}</p> : null}
        {since.rows.length > 0 || frostShift ? (
          <p>
            {[
              since.rows.length === 0
                ? null
                : since.from === 'records'
                  ? t('sources.records')
                  : t('sources.weather', { then, now }),
              frostShift ? t('sources.stations') : null,
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
        ) : null}
        <p>{`${t('sources.era5')} ${t('sources.credits')}`}</p>
      </footer>
    </>
  );
}

/** The photograph and the one number: the plant that stood out most. */
function Hero({
  row,
  name,
  year,
}: {
  row: Anomaly & { event: PlantEvent };
  name: string;
  year: number;
}) {
  const { t } = useTranslation('lifetime');
  const kind = kindOf(row.days);
  const days = Math.abs(roundDays(row.days));
  const weeks = Math.max(4, Math.ceil(days / 7));
  const share = `${(days / (weeks * 7)) * 100}%`;
  return (
    <div className={styles.pair}>
      <figure className={styles.photo}>
        <img src={PHOTOS[row.event]} alt={t(`photos.${row.event}`)} />
      </figure>
      <section className={styles.band}>
        <p className={styles.label}>
          {[t(`events.${row.event}`), name, year].join(' · ')}
        </p>
        <p className={styles.number}>
          {kind === 'onTime' ? (
            <span className={cn(styles.unit, styles.unitWide)}>
              {t('hero.onTime')}
            </span>
          ) : (
            <>
              <span
                className={styles.count}
                aria-hidden='true'
                // As wide as the final number while it counts up to it.
                style={
                  {
                    '--n': days,
                    minWidth: `${String(days).length}ch`,
                  } as CSSProperties
                }
              />
              <span className='sr-only'>{days}</span>
              <span className={styles.unit}>
                {t(`hero.${kind}`, { count: days })}
              </span>
            </>
          )}
        </p>
        {kind === 'onTime' ? null : (
          <div className={styles.scale} aria-hidden='true'>
            <div className={styles.ticks}>
              {Array.from({ length: weeks + 1 }, (_, i) => (
                <span key={i} style={{ left: `${(i / weeks) * 100}%` }}>
                  {/* "usual · 1 · 2 · 3 · 4 wks": the unit once, at the end. */}
                  {i === 0
                    ? t('hero.usual')
                    : i === weeks
                      ? t('hero.weeks', { count: i })
                      : i}
                </span>
              ))}
            </div>
            <div className={styles.rail}>
              <span className={styles.railLine} />
              {Array.from({ length: weeks - 1 }, (_, i) => (
                <span
                  key={i}
                  className={styles.railTick}
                  style={{ left: `${((i + 1) / weeks) * 100}%` }}
                />
              ))}
              <span className={styles.railFill} style={{ width: share }} />
              <span className={styles.railStart} />
              <span className={styles.railDot} style={{ left: share }} />
            </div>
          </div>
        )}
        <p className={styles.caption}>
          {kind === 'onTime'
            ? t('hero.usualCaption')
            : t(kind === 'late' ? 'hero.later' : 'hero.earlier', {
                beyond: row.beyond,
                count: row.others,
              })}
        </p>
      </section>
    </div>
  );
}

/** A plant against its usual day: a dot either side of the middle. */
function TrackRow({
  event,
  days,
  reach,
  words,
}: {
  event: Moment;
  days: number;
  reach: number;
  words: string;
}) {
  const { t } = useTranslation('lifetime');
  const kind = kindOf(days);
  const at = 50 + (50 * Math.max(-reach, Math.min(reach, days))) / reach;
  return (
    <li className={styles.row}>
      <img src={PHOTOS[event]} alt='' loading='lazy' />
      <div className={styles.rowBody}>
        <div className={styles.rowHead}>
          <span>{t(`events.${event}`)}</span>
          <span className={KIND_CLASS[kind]}>{words}</span>
        </div>
        <div className={cn(styles.track, KIND_CLASS[kind])} aria-hidden='true'>
          {kind === 'onTime' ? null : (
            <span
              className={days > 0 ? styles.barLate : styles.barEarly}
              style={{ width: `${Math.abs(at - 50)}%` }}
            />
          )}
          <span className={styles.centre} />
          <span className={styles.dot} style={{ left: `${at}%` }} />
        </div>
      </div>
    </li>
  );
}

/** What people wrote down: the birth decade's day and the last ten years'. */
function CalendarRow({
  row,
  language,
  words,
}: {
  row: SinceRow;
  language: string;
  words: string;
}) {
  const { t } = useTranslation('lifetime');
  const then = calendarAt(row.then!);
  const now = calendarAt(row.now!);
  const earlier = row.days < 0;
  const tone = KIND_CLASS[kindOf(row.days)];
  return (
    <li className={styles.row}>
      <img src={PHOTOS[row.event]} alt='' loading='lazy' />
      <div className={styles.rowBody}>
        <p className='font-semibold'>{t(`events.${row.event}`)}</p>
        <div className={styles.calendar} aria-hidden='true'>
          {MONTH_STARTS.slice(0, -1).map((day, m) =>
            m % 2 ? (
              <span
                key={day}
                className={styles.month}
                style={{
                  left: `${calendarAt(day)}%`,
                  width: `${calendarAt(MONTH_STARTS[m + 1]) - calendarAt(day)}%`,
                }}
              />
            ) : null
          )}
          <span
            className={cn(styles.move, tone)}
            style={{
              left: `${Math.min(then, now)}%`,
              width: `${Math.abs(now - then)}%`,
            }}
          >
            <span
              className={styles.moveLine}
              style={{ transformOrigin: earlier ? 'right' : 'left' }}
            />
            <span
              className={cn(styles.moveThen, styles.hollow)}
              style={{ left: earlier ? '100%' : '0%' }}
            />
            <span
              className={cn(styles.moveNow, styles.filled)}
              style={{ left: earlier ? '0%' : '100%' }}
            />
          </span>
        </div>
        <p className={styles.dates}>
          <span>
            {`${dayWords(row.then!, language)} → ${dayWords(row.now!, language)}`}
          </span>
          <span className={tone}>{words}</span>
        </p>
      </div>
    </li>
  );
}
