import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import report from '@/components/data/Report.module.scss';
import { SeasonCalendar } from '@/components/data/SeasonCalendar';
import { SeasonCountdown } from '@/components/data/SeasonCountdown';
import {
  CONTINENT_PLACE,
  useAtlasCurves,
  useAtlasIndex,
  useInPlace,
  usePlaceName,
} from '@/components/data/use-atlas';
import { ScorecardLine } from '@/components/ForecastScorecard';
import guide from '@/components/guide/Guide.module.scss';
import { GuideFoot } from '@/components/guide/GuideFoot';
import { GuideScene, GuideTop } from '@/components/guide/GuideScene';
import { OnPage } from '@/components/guide/on-page';
import { SpeciesParts } from '@/components/guide/SpeciesParts';
import { LocateButton } from '@/components/LocateButton';
import SEO from '@/components/SEO';
import { ConditionsMeter, SeasonBar } from '@/components/SpeciesSignals';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useRecipesData } from '@/data/recipes';
import {
  CATEGORY_FILTERS,
  useSpeciesData,
  type ForecastRegion,
  type SpeciesWithTranslations,
} from '@/data/species';
import { useCurrentScores } from '@/hooks/use-current-scores';
import { AlertTriangle, MapPin } from '@/lib/icons';
import { speciesHead } from '@/lib/lookalikes';
import { bestPlaces, dayOfYear } from '@/lib/season-atlas';
import { seasonStatus } from '@/lib/season-year';
import { monthsLabel, seasonOf, southern, speciesSeasons } from '@/lib/seasons';
import {
  alternates,
  localPlaces,
  localizedPath,
  pathLanguage,
  seasonPage,
  speciesOfPath,
  type IndexedLanguage,
} from '@/lib/seo-pages';
import { cn, getSpeciesImage } from '@/lib/utils';
import { fetchStrongestSpeciesToday } from '@/lib/worth-foraging-now';
import { useMapStore } from '@/store/mapStore';

/** Photographs at the foot of the page. */
const TILES = 6;
/** Places the calendar lists before "Show all". */
const PLACES = 14;

/** One species on a page of its own (/species/porcini/, /de/arten/steinpilz/).
 *  Most readers land here from a search and know nothing else of the app: it
 *  says what it is and whether it is out, then leads on. */
export default function SpeciesDetailPage() {
  const id = speciesOfPath(useLocation().pathname);
  const all = useSpeciesData();
  const species = all.find(s => s.id === id);
  if (!species) return null;
  return <SpeciesGuide key={species.id} species={species} all={all} />;
}

function SpeciesGuide({
  species,
  all,
}: {
  species: SpeciesWithTranslations;
  all: SpeciesWithTranslations[];
}) {
  const { t, i18n } = useTranslation(['species', 'common', 'reports']);
  const { t: tNav } = useTranslation('sidebar');
  const recipes = useRecipesData();
  const current = useCurrentScores();
  const lang = pathLanguage(window.location.pathname) ?? 'en';
  const path = `/species/${species.id}/`;
  const head = speciesHead(species, species.name, (key, vars) =>
    t(`page.${key}`, vars)
  );

  const entries = useMemo(
    () =>
      all
        .map(s => ({
          id: s.id,
          name: s.name,
          href: localizedPath(`/species/${s.id}/`, lang),
          category: s.category,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, lang)),
    [all, lang]
  );
  const groups = CATEGORY_FILTERS.map(({ value, labelKey }) => ({
    label: t(labelKey),
    entries: entries.filter(entry => entry.category === value),
  })).filter(group => group.entries.length > 0);

  // Only what was read near the reader: a region's score is its one best spot,
  // and a mushroom out in one corner of Europe is not out in Europe.
  const near = current?.scope === 'radius' ? current.scores : null;
  const region = current?.regionId;
  const { data: strong } = useQuery({
    queryKey: ['strongest-species', region],
    queryFn: () => fetchStrongestSpeciesToday([region!]),
    enabled: Boolean(region),
    staleTime: Infinity,
  });
  const south = southern(
    useMapStore(state => state.forecastRegion),
    species.forecastRegions
  );
  // Out with it today, its own kind first: near the reader, or else in most
  // places of the region; the calendar's, without a forecast.
  const tiles = useMemo(() => {
    const rank: Record<string, number> | null =
      near ??
      (strong
        ? Object.fromEntries(strong.map(s => [s.speciesId, s.areas]))
        : null);
    const now = seasonOf(new Date(), south);
    return all
      .filter(
        s =>
          s.id !== species.id &&
          !s.compositeOf?.length &&
          (rank
            ? rank[s.id] !== undefined
            : speciesSeasons(s.season).includes(now))
      )
      .sort(
        (a, b) =>
          Number(b.category === species.category) -
            Number(a.category === species.category) ||
          (rank?.[b.id] ?? 0) - (rank?.[a.id] ?? 0)
      )
      .slice(0, TILES)
      .map(s => ({
        id: s.id,
        name: s.name,
        href: localizedPath(`/species/${s.id}/`, lang),
        photo: getSpeciesImage(s.id),
      }));
  }, [all, species, near, strong, south, lang]);

  return (
    <>
      <SEO
        title={head.title}
        description={head.description}
        canonicalUrl={localizedPath(path, lang)}
        alternates={alternates(path, window.location.origin)}
      />
      <div className='container mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:py-8'>
        <GuideTop
          title={tNav('species')}
          to='/species'
          entries={entries}
          groups={groups}
          current={species.id}
          pickLabel={t('page.allSpecies')}
        />
        <article className={report.report}>
          <GuideScene
            name={species.name}
            latin={species.scientificName}
            photo={getSpeciesImage(species.id)}
          >
            {species.psychoactive ? (
              <Badge variant='warning' className='whitespace-normal'>
                <AlertTriangle />
                {t('sheet.psychoactive')}
              </Badge>
            ) : null}
            {near ? (
              <div className='flex flex-col gap-2'>
                <p className='text-sm text-happy-100'>
                  {t('sheet.today', {
                    place: t('common:worthForagingNow.scopeRadius', {
                      radius: 100,
                    }),
                  })}
                </p>
                {near[species.id] !== undefined ? (
                  <ConditionsMeter score={near[species.id]} tone='band' />
                ) : (
                  <p className='font-medium'>{t('sheet.notToday')}</p>
                )}
              </div>
            ) : null}
            <p className={guide.about}>{species.description}</p>
            <div className={guide.actions}>
              <Button asChild>
                <Link to='/map' search={{ species: species.id }}>
                  <MapPin />
                  {t('viewOnMap')}
                </Link>
              </Button>
              <LocateButton band />
            </div>
          </GuideScene>

          <Seasons
            species={species}
            lang={lang}
            south={south}
            region={region}
          />

          <OnPage value={true}>
            <SpeciesParts species={species} recipes={recipes} />
          </OnPage>

          <GuideFoot
            title={t('groups.now')}
            tiles={tiles}
            blocks={[
              {
                to: '/worth-foraging-now',
                title: t('common:worthForagingNow.title'),
                text: t('common:worthForagingNow.description'),
              },
              {
                to: seasonPage('europe', 'mushroom', i18n.language),
                title: t('reports:more.seasons.title'),
                text: t('reports:more.seasons.text'),
              },
            ]}
            indexTitle={t('page.allSpecies')}
            groups={groups}
            current={species.id}
          />
        </article>
      </div>
    </>
  );
}

/** The atlas's whole map for each forecast region. */
const REGION_PLACE: Record<ForecastRegion, string> = {
  NE: CONTINENT_PLACE.EU,
  SE: CONTINENT_PLACE.EU,
  USE: CONTINENT_PLACE.US,
  USW: CONTINENT_PLACE.US,
  ANZ: CONTINENT_PLACE.ANZ,
  RU: CONTINENT_PLACE.RU,
};

/** When it is out: the days left or to go (in the page language's own country,
 *  or else on the reader's continent), beside how the forecast did on it; then
 *  the season place by place. */
function Seasons({
  species,
  lang,
  south,
  region,
}: {
  species: SpeciesWithTranslations;
  lang: IndexedLanguage;
  south: boolean;
  /** The reader's forecast region, once it is known. */
  region: ForecastRegion | undefined;
}) {
  const { t, i18n } = useTranslation(['species', 'reports', 'common']);
  const index = useAtlasIndex().data;
  const curves = useAtlasCurves().data;
  const placeName = usePlaceName();
  const inPlace = useInPlace();
  const today = dayOfYear(new Date());
  const places = useMemo(
    () =>
      index && curves
        ? bestPlaces(
            index.places,
            place => curves[place]?.[species.id],
            localPlaces(lang)
          )
        : [],
    [index, curves, species.id, lang]
  );
  const home = localPlaces(lang);
  const best =
    places.find(p => home.includes(p.place.id)) ??
    places.find(p => region && p.place.id === REGION_PLACE[region]) ??
    places[0];
  const status = best ? seasonStatus(best.entry.curve, today) : null;
  const seasons = speciesSeasons(species.season);
  const months = monthsLabel(seasons, i18n.language, south);
  const regions = (species.forecastRegions ?? []).map(region =>
    t(`common:worthForagingNow.regions.${region}`)
  );
  const facts = [
    ...(best ? [{ label: t('season'), value: months }] : []),
    {
      label: t('habitat'),
      value: species.habitat ? t(`habitats.${species.habitat}`) : '',
    },
    { label: t('sheet.whereItGrows'), value: regions.join(', ') },
  ].filter(fact => fact.value);

  return (
    <>
      <div className={report.pair}>
        <div className={cn(report.words, guide.facts)}>
          <dl>
            {facts.map(fact => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
          <ScorecardLine speciesId={species.id} />
        </div>
        {best && status ? (
          <SeasonCountdown
            label={t(
              status.kind === 'next'
                ? 'reports:season.countdown.nextLabel'
                : 'reports:season.countdown.nowLabel',
              { species: species.name }
            )}
            inPlace={inPlace(best.place)}
            curve={best.entry.curve}
            status={status}
            today={today}
          />
        ) : (
          // No finds to draw a curve from: the calendar's months.
          <section className={report.sand}>
            <p className={report.label}>{t('season')}</p>
            <p className={cn(report.shout, report.words2)}>{months}</p>
            <SeasonBar seasons={seasons} south={south} tone='sand' />
          </section>
        )}
      </div>
      {places.length > 1 ? (
        <SeasonCalendar
          title={t('page.seasons')}
          curves={places.map(({ place, entry }) => [place.id, entry])}
          shown={PLACES}
          day={today}
          current=''
          nameOf={id => placeName(places.find(p => p.place.id === id)!.place)}
          hrefOf={id => seasonPage(id, species.id, lang)}
        />
      ) : null}
    </>
  );
}
