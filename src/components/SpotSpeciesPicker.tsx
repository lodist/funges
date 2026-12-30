import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import {
  SPECIES_DATA,
  type ForecastRegion,
  speciesNameKey,
} from '@/data/species';
import { Check, HelpCircle, Plus, Search } from '@/lib/icons';
import { NAME_LENGTH, type SpotSpecies } from '@/lib/spots';
import { getSpeciesImage } from '@/lib/utils';

/** Lower case without accents, so "jabali" finds "jabalí". */
const plain = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** What grows at a spot: a species of the app's list, the region's own first,
 *  a name the visitor types, or nothing yet. A typed name stays a note. It is
 *  not matched to a species, because the app cannot know the find was that
 *  species. */
export function SpotSpeciesPicker({
  region,
  current,
  onPick,
}: {
  region: ForecastRegion;
  current: SpotSpecies | null;
  onPick: (species: SpotSpecies | null) => void;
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
        plain(species.label).includes(wanted) ||
        plain(species.scientificName).includes(wanted)
    )
    .sort((a, b) => a.label.localeCompare(b.label, i18n.language));
  const isHere = (species: (typeof found)[number]) =>
    species.forecastRegions?.includes(region) ?? false;
  const groups = [
    { key: 'here', species: found.filter(isHere) },
    { key: 'elsewhere', species: found.filter(species => !isHere(species)) },
  ].filter(group => group.species.length);

  return (
    <div className='flex min-w-0 flex-col gap-3'>
      <div className='relative'>
        <Search className='absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground' />
        <Input
          // On a phone the keyboard would hide the list before it is seen.
          autoFocus={!window.matchMedia('(pointer: coarse)').matches}
          value={query}
          maxLength={NAME_LENGTH}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || !typed) return;
            if (found.length === 1) onPick({ id: found[0].id });
            else if (!found.length) onPick({ name: typed });
          }}
          aria-label={t('picker.search')}
          placeholder={t('picker.search')}
          className='pl-11'
        />
      </div>
      {/* One height whatever the search leaves, so the dialog does not jump. */}
      <div className='h-[min(26rem,55dvh)] overflow-y-auto rounded-card bg-muted p-1.5'>
        {typed ? null : (
          <Row
            picture={
              <HelpCircle className='size-5 text-secondary-foreground' />
            }
            title={t('picker.unknown')}
            onClick={() => onPick(null)}
          />
        )}
        {groups.map(group => (
          <section key={group.key} aria-label={t(`picker.${group.key}`)}>
            <p className='px-2 pt-3 pb-1 type-micro text-muted-foreground'>
              {t(`picker.${group.key}`)}
            </p>
            <ul>
              {group.species.map(species => (
                <li key={species.id}>
                  <Row
                    picture={
                      <img
                        src={getSpeciesImage(species.id) ?? undefined}
                        alt=''
                        loading='lazy'
                        className='size-full object-cover'
                      />
                    }
                    title={species.label}
                    detail={<i>{species.scientificName}</i>}
                    chosen={species.id === current?.id}
                    onClick={() => onPick({ id: species.id })}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
        {/* Last: a listed species of that name is the better pick, it gets a
            forecast. */}
        {typed ? (
          <Row
            picture={<Plus className='size-5 text-secondary-foreground' />}
            title={t('picker.own', { name: typed })}
            detail={t('picker.ownNote')}
            onClick={() => onPick({ name: typed })}
          />
        ) : null}
      </div>
    </div>
  );
}

function Row({
  picture,
  title,
  detail,
  chosen = false,
  onClick,
}: {
  picture: ReactNode;
  title: string;
  detail?: ReactNode;
  chosen?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type='button'
      aria-current={chosen || undefined}
      onClick={onClick}
      className='focus-ring flex w-full items-center gap-3 rounded-xl p-1.5 text-left transition-colors hover:bg-happy-50 dark:hover:bg-accent/50'
    >
      <span className='grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-secondary'>
        {picture}
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block text-sm font-medium break-words text-foreground'>
          {title}
        </span>
        {detail ? (
          <span className='block text-xs break-words text-muted-foreground'>
            {detail}
          </span>
        ) : null}
      </span>
      {chosen ? <Check className='mr-2 size-4 text-primary-text' /> : null}
    </button>
  );
}
