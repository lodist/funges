import { useMemo } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import report from '@/components/data/Report.module.scss';
import { SeasonCalendar } from '@/components/data/SeasonCalendar';
import { SeasonCountdown } from '@/components/data/SeasonCountdown';
import {
  useAtlasCurves,
  useAtlasIndex,
  useInPlace,
  usePlaceName,
} from '@/components/data/use-atlas';
import { ScorecardLine } from '@/components/ForecastScorecard';
import guide from '@/components/guide/Guide.module.scss';
import { GuideFoot } from '@/components/guide/GuideFoot';
import { GuideScene, GuideTop } from '@/components/guide/GuideScene';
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
  type SpeciesWithTranslations,
} from '@/data/species';
import { useCurrentScores } from '@/hooks/use-current-scores';
import { useSeasonLabel } from '@/hooks/use-season-label';
import { useSpeciesSeason } from '@/hooks/use-species-season';
import { AlertTriangle, MapPin } from '@/lib/icons';
import { speciesHead } from '@/lib/lookalikes';
import { bestPlaces, dayOfYear } from '@/lib/season-atlas';
import { seasonStatus } from '@/lib/season-year';
import {
  alternates,
  localPlaces,
  localizedPath,
  pathLanguage,
  seasonPage,
  speciesOfPath,
  type IndexedLanguage,
} from '@/lib/seo-pages';
import { inSeason, type SpeciesSeason } from '@/lib/species-season';
import { cn, getSpeciesImage } from '@/lib/utils';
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

  const near = current?.scores;
  const out = current?.out;
  const mapRegion = useMapStore(state => state.forecastRegion);
  const speciesSeason = useSpeciesSeason(current?.regionId ?? mapRegion);
  // Out with it today, its own kind first; in season, without a forecast.
  const tiles = useMemo(() => {
    const today = new Date();
    return all
      .filter(
        s =>
          s.id !== species.id &&
          !s.compositeOf?.length &&
          (out ? out[s.id] !== undefined : inSeason(speciesSeason(s), today))
      )
      .sort(
        (a, b) =>
          Number(b.category === species.category) -
            Number(a.category === species.category) ||
          (out?.[b.id] ?? 0) - (out?.[a.id] ?? 0)
      )
      .slice(0, TILES)
      .map(s => ({
        id: s.id,
        name: s.name,
        href: localizedPath(`/species/${s.id}/`, lang),
        photo: getSpeciesImage(s.id),
      }));
  }, [all, species, out, speciesSeason, lang]);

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
            season={speciesSeason(species)}
            lang={lang}
          />

          <SpeciesParts species={species} recipes={recipes} />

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

/** When it is out: its months and the days left or to go, in the same place,
 *  beside how the forecast did on it; then the season place by place. */
function Seasons({
  species,
  season,
  lang,
}: {
  species: SpeciesWithTranslations;
  season: SpeciesSeason;
  lang: IndexedLanguage;
}) {
  const { t } = useTranslation(['species', 'reports', 'common']);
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
  const seasonLabel = useSeasonLabel();
  const months = seasonLabel(season);
  // Where it was measured; nowhere, for a season from the calendar.
  const place = index?.places.find(p => p.id === season.place);
  const curve = place && curves?.[place.id]?.[species.id]?.curve;
  const status = curve && seasonStatus(curve, today);
  const regions = (species.forecastRegions ?? []).map(region =>
    t(`common:worthForagingNow.regions.${region}`)
  );
  const facts = [
    ...(place
      ? [{ label: t('season'), value: `${months} ${inPlace(place)}` }]
      : []),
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
        {place && curve && status ? (
          <SeasonCountdown
            label={t(
              status.kind === 'next'
                ? 'reports:season.countdown.nextLabel'
                : 'reports:season.countdown.nowLabel',
              { species: species.name }
            )}
            inPlace={inPlace(place)}
            curve={curve}
            status={status}
            today={today}
          />
        ) : (
          // No finds here to draw a curve from: the calendar's months.
          <section className={report.sand}>
            <p className={report.label}>{t('season')}</p>
            <p className={cn(report.shout, report.words2)}>{months}</p>
            <SeasonBar season={season} tone='sand' />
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
