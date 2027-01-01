import { useTranslation } from 'react-i18next';
import { getRecipesBySpecies, type Recipe } from '@/data/recipes';
import type { SpeciesWithTranslations } from '@/data/species';
import { lookalikeGroups } from '@/lib/lookalikes';
import { GuideText, GuideTexts } from './GuidePart';
import { Kitchen } from './Kitchen';
import { Lookalikes } from './Lookalikes';

/** What the catalog has written about a species, under its page's opening. */
export function SpeciesParts({
  species,
  recipes,
}: {
  species: SpeciesWithTranslations;
  recipes: Recipe[];
}) {
  const { t, i18n } = useTranslation('species');
  // The full text under list_of_species.<key>.guide, where it is written.
  const key = species.translationKey;
  const guide = (part: string) =>
    i18n.exists(`species:list_of_species.${key}.guide.${part}`)
      ? t(`list_of_species.${key}.guide.${part}`)
      : null;
  // First the dish it is the heart of, not one it only seasons.
  const place = (dish: Recipe) => dish.species.indexOf(species.id);
  const dishes = getRecipesBySpecies(species.id, recipes).sort(
    (a, b) => place(a) - place(b)
  );

  return (
    <>
      <GuideText title={t('guide.identify')} text={guide('identify')} />

      <Lookalikes key={species.id} groups={lookalikeGroups(species)} />

      <GuideTexts
        parts={[
          {
            title: t(guide('habitat') ? 'guide.habitat' : 'howTo'),
            text: guide('habitat') ?? species.howTo,
          },
          { title: t('guide.season'), text: guide('season') },
          { title: t('guide.picking'), text: guide('picking') },
        ]}
      />
      {dishes.length > 0 ? (
        <Kitchen
          cooking={guide('kitchen')}
          keeps={guide('keeps')}
          dishes={dishes}
        />
      ) : (
        <GuideTexts
          parts={[
            {
              title: t(
                species.psychoactive ? 'guide.medicine' : 'guide.kitchen'
              ),
              text: guide('kitchen'),
            },
            { title: t('guide.keeps'), text: guide('keeps') },
          ]}
        />
      )}
    </>
  );
}
