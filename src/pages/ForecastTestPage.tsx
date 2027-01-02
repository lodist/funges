import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import SEO from '@/components/SEO';
import { HitBar } from '@/components/ForecastScorecard';
import { DataHeader } from '@/components/data/DataHeader';
import { MoreReports } from '@/components/data/MoreReports';
import { useAtlasIndex, usePlaceName } from '@/components/data/use-atlas';
import styles from '@/components/data/Report.module.scss';
import own from './ForecastTestPage.module.scss';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { useSpeciesData } from '@/data/species';
import {
  type Continent,
  type Scorecard,
  type Tally,
  formatDay,
  formatShare,
  timesInTen,
  useScorecard,
} from '@/lib/scorecard';
import { prefersReducedMotion } from '@/lib/motion';
import { CONTINENT_PLACE } from '@/lib/season-atlas';
import { cn, getSpeciesImage } from '@/lib/utils';

type Test = 'place' | 'season';
/** The finds the dots count: all of them, or one place's or mushroom's. */
const ALL = 'all';
/** Rows before "Show all". */
const FEW = 10;

export default function ForecastTestPage() {
  const { t } = useTranslation('reports');
  const card = useScorecard();
  return (
    <div className='container mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:py-8'>
      <SEO title={t('test.seoTitle')} description={t('test.seoDescription')} />
      <DataHeader active='test' />
      {card ? (
        <Report card={card} />
      ) : card === null ? (
        <Failed />
      ) : (
        <SkeletonGroup>
          <Skeleton className='h-160 w-full rounded-card' />
        </SkeletonGroup>
      )}
    </div>
  );
}

interface Row {
  id: string;
  name: string;
  share: number;
  finds: number;
}
const ranked = <R extends Row>(rows: R[]) =>
  rows.sort((a, b) => b.share - a.share || a.name.localeCompare(b.name));

/** No results to show, but still a way to the other reports. */
function Failed() {
  const { t } = useTranslation('common');
  return (
    <>
      <p className='text-muted-foreground'>{t('data.loadFailed')}</p>
      <MoreReports after='test' />
    </>
  );
}

function Report({ card }: { card: Scorecard }) {
  const { t, i18n } = useTranslation(['reports', 'common']);
  const language = i18n.language;
  const speciesData = useSpeciesData();
  const placeName = usePlaceName();
  const index = useAtlasIndex();
  const place = card.place?.all ? card.place : null;
  const season = card.season;
  const [test, setTest] = useState<Test>(place ? 'place' : 'season');
  const [picked, setPicked] = useState(ALL);
  const scene = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const rows = useMemo(() => {
    const name = (id: string) => speciesData.find(s => s.id === id)?.name ?? id;
    const entries =
      test === 'place'
        ? Object.entries(place?.all?.species ?? {}).map(
            ([id, tally]) => [id, tally.place, tally.finds] as const
          )
        : Object.entries(season?.species ?? {}).map(
            ([id, tally]) => [id, tally.auc, tally.finds] as const
          );
    return ranked(
      entries.map(([id, share, finds]) => ({
        id,
        share,
        finds,
        name: name(id),
      }))
    );
  }, [test, place, season, speciesData]);
  const named = (tallies: [string, Tally][]) =>
    tallies.flatMap(([id, tally]) => {
      const at = index.data?.places.find(p => p.id === id);
      return at
        ? [
            {
              id,
              kind: at.kind,
              name: placeName(at),
              share: tally.place,
              finds: tally.finds,
            },
          ]
        : [];
    });
  const places = ranked(named(Object.entries(place?.places ?? {})));
  const continents = named(
    Object.entries(place?.continents ?? {}).map(([id, tally]) => [
      CONTINENT_PLACE[id as Continent],
      tally,
    ])
  );
  const all =
    test === 'place' && place?.all
      ? { share: place.all.place, ...place, finds: place.all.finds }
      : season
        ? { share: season.all.auc, ...season, finds: season.all.finds }
        : null;
  if (!all || !rows.length) return <Failed />;
  const byName = (list: Row[]) =>
    [...list].sort((a, b) => a.name.localeCompare(b.name, language));
  // The season test compares days, not places: it has no result per country.
  const groups = [
    ...(test === 'place'
      ? [
          { label: t('common:data.atlas.groups.continents'), rows: continents },
          {
            label: t('common:data.atlas.groups.countries'),
            rows: places.filter(p => p.kind === 'country'),
          },
          {
            label: t('common:data.atlas.groups.states'),
            rows: places.filter(p => p.kind === 'state'),
          },
        ]
      : []),
    { label: t('test.mushrooms'), rows },
  ].filter(group => group.rows.length);
  const pick = groups.flatMap(g => g.rows).find(row => row.id === picked);
  const shown = pick ?? all;
  const pictured =
    rows.find(row => row.id === pick?.id) ??
    rows.reduce((a, b) => (b.finds > a.finds ? b : a));
  // Never a round hundred: nothing here is certain.
  const share = Math.min(99, Math.round(shown.share * 100));
  const from = formatDay(all.since, language);
  const to = formatDay(all.until, language);

  /** A row picked further down: its dots are at the top. The chosen row again
   *  is back to all the finds. */
  const choose = (id: string) => {
    setPicked(id === pick?.id ? ALL : id);
    heading.current?.focus({ preventScroll: true });
    // Only the root <main> scrolls (IdentifyPage has why).
    const scroller = scene.current?.closest('main');
    if (!scene.current || !scroller) return;
    scroller.scrollTo({
      top:
        scroller.scrollTop +
        scene.current.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top -
        16,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  return (
    <article className={styles.report}>
      <header className={cn(styles.scene, own.scene)} ref={scene}>
        <div className={styles.words}>
          <div className={styles.picks}>
            <Select value={pick?.id ?? ALL} onValueChange={setPicked}>
              <SelectTrigger aria-label={t('test.pick')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('test.everything')}</SelectItem>
                {groups.map(group => (
                  <SelectGroup key={group.label}>
                    <SelectLabel>{group.label}</SelectLabel>
                    {byName(group.rows).map(row => (
                      <SelectItem key={row.id} value={row.id}>
                        {row.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>
          {place && season ? (
            <div
              className={styles.choices}
              role='group'
              aria-label={t('test.choose')}
            >
              {(['place', 'season'] as const).map(id => (
                <button
                  key={id}
                  type='button'
                  className='focus-ring'
                  aria-pressed={id === test}
                  onClick={() => setTest(id)}
                >
                  {t(`test.${id}`)}
                </button>
              ))}
            </div>
          ) : null}
          <h1 ref={heading} tabIndex={-1} className='outline-none'>
            {t('test.title', { share })}
          </h1>
          <p className={styles.lead}>
            {t(test === 'place' ? 'test.placeLead' : 'test.seasonLead', {
              share,
            })}
          </p>
        </div>
        <Dots key={`${test} ${pick?.id}`} share={share} />
      </header>

      <div className={styles.pair}>
        <figure className={styles.photo}>
          <img src={getSpeciesImage(pictured.id) ?? ''} alt={pictured.name} />
        </figure>
        <section className={styles.sand}>
          <p className={styles.label}>{t('test.finds')}</p>
          <p className={styles.number}>
            <span className={own.finds}>
              {shown.finds.toLocaleString(language)}
            </span>
            <span className={styles.unit}>{t('test.findsUnit')}</span>
          </p>
          <p>{t('test.findsText', { since: from, until: to })}</p>
        </section>
      </div>

      <section className={styles.section}>
        <div className={styles.intro}>
          <h2>{t('test.species.title')}</h2>
          <p>{t('test.species.text')}</p>
        </div>
        <Bars
          key={test}
          rows={rows}
          all={count => t('test.species.all', { count })}
          photo={id => getSpeciesImage(id)}
          picked={pick?.id}
          onPick={choose}
        />
      </section>

      {test === 'place' && places.length ? (
        <section className={styles.section}>
          <div className={styles.intro}>
            <h2>{t('test.places.title')}</h2>
            <p>{t('test.places.text')}</p>
          </div>
          <Bars
            rows={places}
            all={count => t('test.places.all', { count })}
            picked={pick?.id}
            onPick={choose}
          />
        </section>
      ) : null}

      <section className={styles.section}>
        <div className={styles.intro}>
          <h2>{t('common:data.scorecard.howTitle')}</h2>
        </div>
        <ul className={cn(styles.body, styles.sentences)}>
          <li>{t('common:data.scorecard.how.replay')}</li>
          {place ? (
            <>
              <li>{t('common:data.scorecard.how.spots')}</li>
              {place.unseen ? (
                <li>
                  {t('common:data.scorecard.how.unseen', {
                    finds: place.unseen.finds.toLocaleString(language),
                    since: formatDay(place.unseen.since, language),
                    times: timesInTen(place.unseen.place),
                  })}
                </li>
              ) : null}
              <li>{t('common:data.scorecard.how.everything')}</li>
            </>
          ) : null}
          {season ? (
            <li>
              {t('common:data.scorecard.seasonIntro', {
                since: formatDay(season.since, language),
                until: formatDay(season.until, language),
                spots: season.spots.toLocaleString(language),
              })}
            </li>
          ) : null}
          <li>{t('common:data.scorecard.how.season')}</li>
          <li>
            {t('common:data.scorecard.how.late', {
              updated: formatDay(card.updated_at, language),
            })}
          </li>
        </ul>
      </section>
      <MoreReports after='test' />
    </article>
  );
}

/** A hundred tries as a hundred dots, lit one after the other as far as the
 *  forecast got; a line where a coin toss would have stopped. */
function Dots({ share }: { share: number }) {
  const { t } = useTranslation('reports');
  return (
    <figure
      className={own.tries}
      role='img'
      aria-label={t('test.dots', { share })}
    >
      <div className={own.dots} aria-hidden='true'>
        {Array.from({ length: 100 }, (_, i) => (
          <span
            key={i}
            className={cn(i < share && own.lit)}
            style={{ '--i': i } as CSSProperties}
          />
        ))}
        <span className={own.coin}>
          <span>{t('test.coin')}</span>
        </span>
      </div>
    </figure>
  );
}

function Bars({
  rows,
  all,
  photo,
  picked,
  onPick,
}: {
  rows: Row[];
  all: (count: number) => string;
  photo?: (id: string) => string | null;
  picked: string | undefined;
  onPick: (id: string) => void;
}) {
  const { t, i18n } = useTranslation(['reports', 'common']);
  const [open, setOpen] = useState(false);
  return (
    <div className={cn(styles.body, 'flex flex-col items-start gap-5')}>
      <ul className={cn(styles.rows, 'w-full')}>
        {(open ? rows : rows.slice(0, FEW)).map(row => (
          <li key={row.id}>
            <button
              type='button'
              aria-pressed={row.id === picked}
              onClick={() => onPick(row.id)}
              className={cn(styles.row, own.pick, 'focus-ring')}
            >
              {photo ? (
                <img src={photo(row.id) ?? ''} alt='' loading='lazy' />
              ) : null}
              <span className={styles.rowBody}>
                <span className={styles.rowHead}>
                  <span>{row.name}</span>
                  <span className='text-sm'>
                    <span className='text-muted-foreground'>
                      {t('common:data.scorecard.finds', {
                        count: row.finds,
                        finds: row.finds.toLocaleString(i18n.language),
                      })}
                    </span>{' '}
                    <strong className='ml-2 tabular-nums'>
                      {formatShare(row.share, i18n.language)}
                    </strong>
                  </span>
                </span>
                <HitBar share={row.share} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > FEW ? (
        <Button variant='outline' onClick={() => setOpen(was => !was)}>
          {open ? t('reports:test.fewer') : all(rows.length)}
        </Button>
      ) : null}
    </div>
  );
}
