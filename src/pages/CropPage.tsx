import { useMemo } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import report from '@/components/data/Report.module.scss';
import guide from '@/components/guide/Guide.module.scss';
import { CropParts } from '@/components/guide/CropParts';
import { CropMonths, CropWeek } from '@/components/guide/CropWeek';
import { GuideFoot } from '@/components/guide/GuideFoot';
import { GuideScene, GuideTop } from '@/components/guide/GuideScene';
import { SowingRow } from '@/components/guide/SowingRow';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { useGardenCrop } from '@/hooks/use-garden-crop';
import { BAND_OUTLINE_CLASS } from '@/lib/band-surface';
import { CROPS, KINDS, huertaImage, type Crop } from '@/lib/huerta';
import { huertaApiConfigured } from '@/lib/huerta-api';
import { useSession } from '@/lib/huerta-session';
import { CalendarRange, MapPin } from '@/lib/icons';
import { shownPlace } from '@/lib/place-names';
import { partners } from '@/lib/planner';
import {
  alternates,
  cropOfPath,
  cropPageDescription,
  huertaPage,
  localizedPath,
  pathLanguage,
} from '@/lib/seo-pages';

/** Photographs at the foot of the page. */
const TILES = 6;

/** One crop on a public page (/huerta/crops/broad-beans/, in German
 *  /de/huerta/pflanzen/dicke-bohnen/): how to grow it, for links and search.
 *  A reader with a garden opens it from the crop list, and also sees whether
 *  it goes in this week there. */
export default function CropPage() {
  const id = cropOfPath(useLocation().pathname);
  const crop = CROPS.find(c => c.id === id);
  if (!crop) return null;
  return <CropGuide key={crop.id} crop={crop} />;
}

function CropGuide({ crop }: { crop: Crop }) {
  const { t, i18n } = useTranslation('huerta');
  // The crop list is behind sign-in; a build without the Worker shows it all.
  const signedIn = Boolean(useSession()) || !huertaApiConfigured;
  const garden = useGardenCrop(crop);
  const advice = garden?.advice;
  const path = `/huerta/crops/${crop.id}/`;
  const lang = pathLanguage(window.location.pathname) ?? 'en';
  const name = t(`crops.${crop.id}`);
  const vars = {
    name,
    start: t(`page.start.${crop.how}`),
    end: t(`page.end.${crop.kind}`),
  };

  const entries = useMemo(
    () =>
      CROPS.map(c => ({
        id: c.id,
        name: t(`crops.${c.id}`),
        href: localizedPath(`/huerta/crops/${c.id}/`, lang),
        kind: c.kind,
      })).sort((a, b) => a.name.localeCompare(b.name, lang)),
    [t, lang]
  );
  const groups = KINDS.filter(kind => kind !== 'all')
    .map(kind => ({
      label: t(`kinds.${kind}`),
      entries: entries.filter(entry => entry.kind === kind),
    }))
    .filter(group => group.entries.length > 0);

  // Its good neighbours in the bed.
  const good = new Set(
    partners(crop.id)
      .filter(pair => !pair.bad)
      .flatMap(pair => pair.with)
  );
  const beside = entries.filter(entry => good.has(entry.id));
  const tiles = (
    beside.length > 2
      ? beside
      : entries.filter(
          entry => entry.kind === crop.kind && entry.id !== crop.id
        )
  ).slice(0, TILES);

  return (
    <>
      <SEO
        title={t('page.title', vars)}
        // What the page covers, then the crop in its own words.
        description={cropPageDescription(
          `${t('page.description', vars)} ${t(`grow.${crop.id}.about`)}`.trim()
        )}
        canonicalUrl={localizedPath(path, lang)}
        alternates={alternates(path, window.location.origin)}
      />
      <div className='container mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:py-8'>
        <GuideTop
          title={t(signedIn ? 'title' : 'page.home')}
          to={signedIn ? huertaPage('crops', lang) : '/huerta'}
          entries={entries}
          groups={groups}
          current={crop.id}
          pickLabel={t('page.allCrops')}
        />
        <article className={report.report}>
          <GuideScene
            name={name}
            latin={crop.scientific}
            photo={huertaImage(`crops/${crop.id}`)}
            foot={<SowingRow crop={crop} />}
          >
            {garden?.loading ? (
              <SkeletonGroup>
                <Skeleton className='h-24 w-64 max-w-full bg-happy-50/15 dark:bg-happy-50/15' />
              </SkeletonGroup>
            ) : advice ? (
              <CropWeek crop={crop} advice={advice} need={garden.need} />
            ) : null}
            <p className={guide.about}>{t(`grow.${crop.id}.about`)}</p>
            <div className={guide.actions}>
              {garden ? (
                <Button asChild>
                  <Link
                    to={huertaPage('map', i18n.language)}
                    search={{ crop: crop.id }}
                  >
                    <MapPin />
                    {t('sheet.viewOnMap')}
                  </Link>
                </Button>
              ) : null}
              <Button
                asChild
                variant={garden ? 'outline' : 'default'}
                className={garden ? BAND_OUTLINE_CLASS : undefined}
              >
                <Link
                  to={huertaPage('calendar', i18n.language)}
                  search={{ crop: crop.id }}
                >
                  <CalendarRange />
                  {t('sheet.viewOnCalendar')}
                </Link>
              </Button>
            </div>
          </GuideScene>

          {advice && garden.months ? (
            <CropMonths year={garden.months} place={shownPlace(advice)} />
          ) : null}
          <CropParts
            crop={crop}
            need={garden?.need}
            harvest={garden?.months?.harvest}
            hardy={garden?.hardy}
            soil={garden?.soil}
          />

          <GuideFoot
            title={t(
              beside.length > 2 ? 'grow.goodWith' : `kinds.${crop.kind}`
            )}
            tiles={tiles.map(tile => ({
              ...tile,
              photo: huertaImage(`crops/${tile.id}`),
            }))}
            blocks={[
              {
                to: signedIn
                  ? huertaPage('planner', i18n.language)
                  : '/huerta/signin',
                title: t(signedIn ? 'planner.title' : 'page.signIn'),
                text: t('planner.description'),
              },
              {
                to: huertaPage('calendar', i18n.language),
                title: t('year.title'),
                text: t('year.description'),
              },
            ]}
            indexTitle={t('page.allCrops')}
            groups={groups}
            current={crop.id}
          />
        </article>
      </div>
    </>
  );
}
