import { useTranslation } from 'react-i18next';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { AtlasPlaceSummary } from '@/lib/season-atlas';
import { usePlaceName } from './use-atlas';

/** The atlas's places: continents, countries, then states. */
export function PlaceSelect({
  places,
  value,
  onSelect,
}: {
  places: AtlasPlaceSummary[];
  value: string | undefined;
  onSelect: (place: AtlasPlaceSummary) => void;
}) {
  const { t, i18n } = useTranslation('common');
  const placeName = usePlaceName();
  const byName = (keep: (p: AtlasPlaceSummary) => boolean) =>
    places
      .filter(keep)
      .map(p => ({ ...p, label: placeName(p) }))
      .sort((p, q) => p.label.localeCompare(q.label, i18n.language));
  const groups = [
    { id: 'continents', items: byName(p => p.kind === 'continent') },
    { id: 'countries', items: byName(p => p.kind === 'country') },
    {
      id: 'states',
      items: byName(p => p.kind === 'state' && p.continent === 'US'),
    },
    {
      id: 'auStates',
      items: byName(p => p.kind === 'state' && p.continent === 'ANZ'),
    },
  ];
  return (
    <Select
      value={value}
      onValueChange={id => {
        const place = places.find(p => p.id === id);
        if (place) onSelect(place);
      }}
    >
      <SelectTrigger aria-label={t('data.atlas.place')}>
        <SelectValue placeholder={t('data.atlas.place')} />
      </SelectTrigger>
      <SelectContent>
        {groups.map(group =>
          group.items.length ? (
            <SelectGroup key={group.id}>
              <SelectLabel>{t(`data.atlas.groups.${group.id}`)}</SelectLabel>
              {group.items.map(p => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null
        )}
      </SelectContent>
    </Select>
  );
}
