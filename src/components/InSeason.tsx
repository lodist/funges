import { useTranslation } from 'react-i18next';
import { getSpeciesById, speciesNameKey } from '@/data/species';
import { useSelectMapSpecies } from '@/hooks/use-select-map-species';
import { BAND_SURFACE_CLASS } from '@/lib/band-surface';
import { CATEGORY_ICONS } from '@/lib/categoryIcons';
import { IN_SEASON_CODE } from '@/lib/in-season';
import { cn, getSpeciesImage } from '@/lib/utils';
import { inSeasonHere, useMapStore } from '@/store/mapStore';

/** Up to four of the species in season in one square picture. */
export function InSeasonPicture({ className }: { className?: string }) {
  const { species } = useMapStore(inSeasonHere);
  const shown = species.slice(0, 4);
  return (
    <span
      aria-hidden='true'
      className={cn(
        'grid flex-shrink-0 gap-px overflow-hidden rounded-lg bg-secondary',
        shown.length > 1 && 'grid-cols-2',
        shown.length > 2 && 'grid-rows-2',
        className
      )}
    >
      {shown.length === 0 && (
        <img src={CATEGORY_ICONS.all} alt='' className='h-full w-full p-2' />
      )}
      {shown.map((id, index) => (
        <img
          key={id}
          src={getSpeciesImage(id) ?? undefined}
          alt=''
          className={cn(
            'h-full min-h-0 w-full min-w-0 object-cover',
            shown.length === 3 && index === 0 && 'row-span-2'
          )}
        />
      ))}
    </span>
  );
}

const ITEM_CLASS =
  'focus-ring flex size-11 flex-shrink-0 items-center justify-center rounded-xl p-1 transition-colors';
const itemState = (active: boolean) =>
  active
    ? 'bg-happy-50 dark:bg-happy-50'
    : 'hover:bg-happy-50/10 dark:hover:bg-happy-50/10';

/**
 * What is in season as a row of photos under the species tile: all of it, or
 * one of them alone. It stays while one of them is on the map, so there is a way
 * back; for any other species the map is that species' own.
 */
export function InSeasonRow({ className }: { className?: string }) {
  const { t } = useTranslation('species');
  const selectedSpecies = useMapStore(state => state.selectedSpecies);
  const { species } = useMapStore(inSeasonHere);
  const select = useSelectMapSpecies();

  if (
    !species.length ||
    !selectedSpecies ||
    (selectedSpecies !== IN_SEASON_CODE && !species.includes(selectedSpecies))
  )
    return null;

  return (
    <div
      role='group'
      aria-label={t('groups.now')}
      className={cn(
        'elevation-raised flex w-fit overflow-x-auto rounded-card p-1 [scrollbar-width:none]',
        'max-w-[calc(100vw-5.5rem)]',
        BAND_SURFACE_CLASS,
        className
      )}
    >
      {[IN_SEASON_CODE, ...species].map(code => {
        const active = code === selectedSpecies;
        const all = code === IN_SEASON_CODE;
        const name = all
          ? t('groups.now')
          : t(`list_of_species.${speciesNameKey(code)}`);
        return (
          <button
            key={code}
            type='button'
            aria-pressed={active}
            aria-label={name}
            title={name}
            onClick={() => select(code, { remember: false })}
            className={cn(ITEM_CLASS, itemState(active))}
          >
            {all ? (
              <img src={CATEGORY_ICONS.all} alt='' className='size-7' />
            ) : (
              <span className='relative flex size-full items-center justify-center overflow-hidden rounded-lg bg-secondary'>
                {getSpeciesById(code)?.emoji}
                <img
                  src={getSpeciesImage(code) ?? undefined}
                  alt=''
                  className='absolute inset-0 h-full w-full object-cover'
                  onError={e => {
                    e.currentTarget.hidden = true;
                  }}
                />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
