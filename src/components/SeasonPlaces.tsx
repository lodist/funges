import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  useAtlasCurves,
  useAtlasIndex,
  usePlaceName,
} from '@/components/data/use-atlas';
import { type Say, bestPlaces, curveMonths } from '@/lib/season-atlas';
import { localPlaces, seasonPage } from '@/lib/seo-pages';

/** When a species grows, place by place: links to its pages in the season
 *  atlas, the reader's own countries first. Nothing for a species the atlas
 *  has no curve for, or without the atlas (offline). */
export function SeasonPlaces({
  speciesId,
  lang,
}: {
  speciesId: string;
  /** The page's language. */
  lang: string;
}) {
  const { t, i18n } = useTranslation(['species', 'common']);
  const index = useAtlasIndex().data;
  const curves = useAtlasCurves().data;
  const placeName = usePlaceName();
  const places = useMemo(
    () =>
      index && curves
        ? bestPlaces(
            index.places,
            place => curves[place]?.[speciesId],
            localPlaces(lang)
          )
        : [],
    [index, curves, speciesId, lang]
  );
  if (!places.length) return null;
  const say: Say = (key, vars) => t(`common:data.${key}`, vars);
  return (
    <section className='flex flex-col gap-3'>
      <h2 className='text-base font-semibold text-foreground'>
        {t('page.seasons')}
      </h2>
      <ul className='grid gap-x-8 text-sm sm:grid-cols-2'>
        {places.map(({ place, entry }) => (
          <li key={place.id}>
            <Link
              to={seasonPage(place.id, speciesId, lang)}
              className='focus-ring group flex min-h-11 items-center justify-between gap-4 rounded border-b border-border'
            >
              <span className='text-primary-text group-hover:underline'>
                {placeName(place)}
              </span>
              <span className='text-right text-muted-foreground'>
                {curveMonths(entry.curve, i18n.language, say)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
