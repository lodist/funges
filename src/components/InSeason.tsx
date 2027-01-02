import { useTranslation } from 'react-i18next';
import inSeasonPicture from '@/assets/in-season.webp';
import { getSpeciesById, speciesNameKey } from '@/data/species';
import { useSelectMapSpecies } from '@/hooks/use-select-map-species';
import { BAND_SURFACE_CLASS } from '@/lib/band-surface';
import { IN_SEASON_CODE } from '@/lib/in-season';
import { cn, getSpeciesImage } from '@/lib/utils';
import { inSeasonHere, useMapStore } from '@/store/mapStore';

/** The view's own picture: a mushroom, a berry and a nut. */
export function InSeasonPicture({ className }: { className?: string }) {
  return (
    <img
      src={inSeasonPicture}
      alt=''
      className={cn('flex-shrink-0 rounded-lg object-cover', className)}
    />
  );
}

/** The chosen photo wears a light-green line; a filled chip behind it, as in the
 *  dock, would frame the photo in white. */
const outline = (active: boolean) =>
  active
    ? 'ring-2 ring-happy-300'
    : 'transition-shadow group-hover:ring-1 group-hover:ring-happy-300';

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
            className='focus-ring group size-11 flex-shrink-0 rounded-xl p-1'
          >
            {all ? (
              <InSeasonPicture className={cn('size-full', outline(active))} />
            ) : (
              <span
                className={cn(
                  'relative flex size-full items-center justify-center overflow-hidden rounded-lg bg-secondary',
                  outline(active)
                )}
              >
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
