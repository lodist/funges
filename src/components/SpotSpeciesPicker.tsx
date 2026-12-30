import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import {
  SPECIES_DATA,
  type ForecastRegion,
  speciesNameKey,
} from '@/data/species';
import { Plus, Search } from '@/lib/icons';
import { NAME_LENGTH, type SpotSpecies } from '@/lib/spots';
import { getSpeciesImage } from '@/lib/utils';

/** Lower case without accents, so "jabali" finds "jabalí". */
const plain = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

const ROW_CLASS =
  'focus-ring flex min-h-11 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-happy-50 dark:hover:bg-accent/50';

/** One species for a spot: from the app's list, the region's own first, or
 *  under a name the visitor types. A typed name stays a note. It is not matched
 *  to a species, because the app cannot know the find was that species. */
export function SpotSpeciesPicker({
  region,
  taken,
  onPick,
}: {
  region: ForecastRegion;
  taken: SpotSpecies[];
  onPick: (species: Omit<SpotSpecies, 'found'>) => void;
}) {
  const { t, i18n } = useTranslation('spots');
  const { t: tSpecies } = useTranslation('species');
  const [query, setQuery] = useState('');
  const typed = query.trim().slice(0, NAME_LENGTH);
  const wanted = plain(query);

  const found = SPECIES_DATA.map(species => ({
    ...species,
    label: tSpecies(`list_of_species.${speciesNameKey(species.id)}`),
  }))
    .filter(
      species =>
        !taken.some(entry => entry.id === species.id) &&
        (plain(species.label).includes(wanted) ||
          plain(species.scientificName).includes(wanted))
    )
    .sort((a, b) => a.label.localeCompare(b.label, i18n.language));
  const isHere = (species: (typeof found)[number]) =>
    species.forecastRegions?.includes(region) ?? false;
  const groups = [
    { key: 'here', species: found.filter(isHere) },
    { key: 'elsewhere', species: found.filter(species => !isHere(species)) },
  ].filter(group => group.species.length);
  const canTakeTyped =
    typed !== '' &&
    !taken.some(entry => entry.name && plain(entry.name) === wanted);

  return (
    <div className='flex flex-col gap-2'>
      <div className='relative'>
        <Search className='absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground' />
        <Input
          autoFocus
          value={query}
          maxLength={NAME_LENGTH}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter') return;
            // Not the form's: Enter here would save the spot half filled in.
            event.preventDefault();
            if (wanted && found.length === 1) onPick({ id: found[0].id });
            else if (!found.length && canTakeTyped) onPick({ name: typed });
          }}
          aria-label={t('picker.search')}
          placeholder={t('picker.search')}
          className='pl-11'
        />
      </div>
      <div className='max-h-64 overflow-y-auto rounded-card bg-muted p-1.5'>
        {groups.map(group => (
          <section key={group.key} aria-label={t(`picker.${group.key}`)}>
            <p className='px-2 pt-2 pb-1 type-micro text-muted-foreground'>
              {t(`picker.${group.key}`)}
            </p>
            <ul>
              {group.species.map(species => (
                <li key={species.id}>
                  <button
                    type='button'
                    className={ROW_CLASS}
                    onClick={() => onPick({ id: species.id })}
                  >
                    <img
                      src={getSpeciesImage(species.id) ?? undefined}
                      alt=''
                      loading='lazy'
                      className='size-10 shrink-0 rounded-lg bg-secondary object-cover'
                    />
                    <span className='min-w-0'>
                      <span className='block text-sm font-medium break-words text-foreground'>
                        {species.label}
                      </span>
                      <span className='block text-xs break-words text-muted-foreground italic'>
                        {species.scientificName}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {/* Last: a listed species of that name is the better pick, it gets a
            forecast. */}
        {canTakeTyped ? (
          <button
            type='button'
            className={ROW_CLASS}
            onClick={() => onPick({ name: typed })}
          >
            <span className='grid size-10 shrink-0 place-items-center rounded-lg bg-card'>
              <Plus className='size-4 text-primary-text' />
            </span>
            <span className='min-w-0'>
              <span className='block text-sm font-semibold break-words text-foreground'>
                {t('picker.own', { name: typed })}
              </span>
              <span className='block text-xs text-muted-foreground'>
                {t('picker.ownNote')}
              </span>
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
