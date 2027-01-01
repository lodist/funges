import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { getRecipesBySpecies, type Recipe } from '@/data/recipes';
import type { SpeciesWithTranslations } from '@/data/species';
import type { ToxicSeverity } from '@/data/toxic-species';
import { AlertTriangle } from '@/lib/icons';
import { lookalikesOf } from '@/lib/lookalikes';
import { GuidePart, GuideSource, GuideText, GuideTexts } from './GuidePart';

const SEVERITY_LABEL: Record<ToxicSeverity, string> = {
  lethal: 'identify:results.lethalLabel',
  toxic: 'identify:results.toxicLabel',
  inedible: 'identify:results.inedibleLabel',
};

/** What the catalog has written about a species, under its opening: on its
 *  sheet, and on its own page (GuidePart lays each out for where it is). */
export function SpeciesParts({
  species,
  recipes,
}: {
  species: SpeciesWithTranslations;
  recipes: Recipe[];
}) {
  const { t, i18n } = useTranslation(['species', 'common', 'identify']);
  // The full sheet under list_of_species.<key>.guide, where it is written.
  const key = species.translationKey;
  const guide = (part: string) =>
    i18n.exists(`species:list_of_species.${key}.guide.${part}`)
      ? t(`list_of_species.${key}.guide.${part}`)
      : null;
  // A composite (Chanterelles, Boletus) warns of its members' look-alikes.
  const ids = useMemo(
    () => [species.id, ...(species.compositeOf ?? [])],
    [species.id, species.compositeOf]
  );
  const lookalikes = useMemo(() => lookalikesOf(species), [species]);
  // Several look-alikes share a check; say each one once.
  const checks = [
    ...new Set(
      lookalikes.flatMap(
        toxic => toxic.checksFor?.[species.id] ?? toxic.checkKeys
      )
    ),
  ];
  const criticalNotes = [
    ...new Set(
      lookalikes.flatMap(toxic =>
        (toxic.criticalConfusions ?? [])
          .filter(confusion => ids.includes(confusion.catalogId))
          .map(confusion => confusion.noteKey)
      )
    ),
  ];
  const dishes = getRecipesBySpecies(species.id, recipes);

  return (
    <>
      <GuideText title={t('guide.identify')} text={guide('identify')} />

      {lookalikes.length > 0 ? (
        <GuidePart
          warning
          title={
            <span className='flex items-center gap-2'>
              <AlertTriangle className='size-[0.9em] shrink-0' />
              {t('sheet.lookalikes')}
            </span>
          }
        >
          {criticalNotes.map(noteKey => (
            <p key={noteKey} className='font-medium leading-relaxed'>
              {t(`identify:${noteKey}`)}
            </p>
          ))}
          <ul className='flex flex-col gap-1'>
            {lookalikes.map(toxic => (
              <li key={toxic.id}>
                <i>{toxic.scientificName}</i>
                {' · '}
                <span className='font-semibold'>
                  {t(SEVERITY_LABEL[toxic.severity])}
                </span>
              </li>
            ))}
          </ul>
          {checks.length > 0 ? (
            <div className='flex flex-col gap-1'>
              <h3 className='font-semibold'>{t('sheet.tellApart')}</h3>
              <ul className='list-disc space-y-1 pl-5 leading-relaxed'>
                {checks.map(checkKey => (
                  <li key={checkKey}>{t(`identify:${checkKey}`)}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </GuidePart>
      ) : null}

      <GuideTexts
        parts={[
          {
            title: t(guide('habitat') ? 'guide.habitat' : 'howTo'),
            text: guide('habitat') ?? species.howTo,
          },
          { title: t('guide.season'), text: guide('season') },
        ]}
      />
      <GuideTexts
        parts={[
          { title: t('guide.picking'), text: guide('picking') },
          {
            title: t(species.psychoactive ? 'guide.medicine' : 'guide.kitchen'),
            text: guide('kitchen'),
          },
          { title: t('guide.keeps'), text: guide('keeps') },
        ]}
      />

      {dishes.length > 0 ? (
        <GuidePart title={t('common:worthForagingNow.kitchenPayoff')}>
          <ul className='flex flex-wrap gap-2'>
            {dishes.map(dish => (
              <li key={dish.id} className='min-w-0 max-w-full'>
                <Link
                  to='/recipes'
                  search={{ q: dish.title }}
                  className='focus-ring flex min-h-12 items-center gap-3 rounded-full bg-muted py-1 pr-4 pl-1 text-sm font-medium text-foreground transition-colors hover:bg-happy-50 dark:hover:bg-accent/50'
                >
                  {dish.image ? (
                    <img
                      src={dish.image}
                      alt=''
                      loading='lazy'
                      decoding='async'
                      className='size-10 shrink-0 rounded-full object-cover'
                    />
                  ) : null}
                  <span className='line-clamp-2 leading-tight'>
                    {dish.title}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </GuidePart>
      ) : null}

      {guide('source') ? (
        <GuideSource>
          {t('guide.source')}: {guide('source')}
        </GuideSource>
      ) : null}
    </>
  );
}
