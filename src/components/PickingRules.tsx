import { useEffect, useState } from 'react';
import type { GeoJSONFeature } from 'maplibre-gl';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { speciesNameKey } from '@/data/species';
import { ChevronDown, ExternalLink, Gavel } from '@/lib/icons';
import {
  type PickingNote,
  type PickingRule,
  type PickingRules as Rules,
  loadPickingRules,
} from '@/lib/picking-rules';
import { placeLabel } from '@/lib/season-atlas';

const UNITS: Record<string, [unit: string, display: 'short' | 'long']> = {
  kg: ['kilogram', 'short'],
  l: ['liter', 'long'],
  gal: ['gallon', 'long'],
};

/** `YYYY-MM-DD`, or `MM-DD` for a day of any year. */
const dayLabel = (day: string, language: string) =>
  new Intl.DateTimeFormat(language, {
    day: 'numeric',
    month: 'long',
    ...(day.length > 5 && { year: 'numeric' }),
  }).format(new Date(`${day.length > 5 ? '' : '2026-'}${day}T12:00:00`));

const list = (items: string[], language: string) =>
  new Intl.ListFormat(language).format(items);

/** Weekdays by number, Sunday being 0. */
const weekdays = (days: number[], language: string) =>
  list(
    days.map(day =>
      new Intl.DateTimeFormat(language, { weekday: 'long' }).format(
        // 1 February 2026 was a Sunday.
        new Date(2026, 1, 1 + day)
      )
    ),
    language
  );

function noteText(note: PickingNote, t: TFunction, language: string): string {
  const say = (key: string, vars?: Record<string, unknown>) =>
    t(`map:pickingRules.notes.${key}`, vars);
  if (typeof note === 'string') return say(note);
  if ('hours' in note) {
    if (note.hours === 'daylight') return say('daylight');
    const [from, to] = note.hours;
    return to ? say('hours', { from, to }) : say('fromToNightfall', { from });
  }
  if ('closedWeekdays' in note)
    return say('closedWeekdays', {
      days: weekdays(note.closedWeekdays, language),
    });
  if ('openWeekdays' in note)
    return say('openWeekdays', { days: weekdays(note.openWeekdays, language) });
  if ('closedUntil' in note)
    return say('closedUntil', { day: note.closedUntil });
  if ('untilFromOctober' in note)
    return say('untilFromOctober', { to: note.untilFromOctober });
  if ('bannedIn' in note)
    return say('bannedIn', { places: list(note.bannedIn, language) });
  const { species, from, to } = note.season;
  return say(to ? 'season' : 'seasonFrom', {
    species: list(
      species.map(id => t(`species:list_of_species.${speciesNameKey(id)}`)),
      language
    ),
    from: dayLabel(from, language),
    ...(to && { to: dayLabel(to, language) }),
  });
}

export function RegionRules({
  rule,
  checked,
  truffles = false,
}: {
  rule: PickingRule;
  checked: string;
  truffles?: boolean;
}) {
  const { t, i18n } = useTranslation(['map', 'species']);
  // As in placeLabel: the app's Portuguese is Portugal's.
  const language = i18n.language === 'pt' ? 'pt-PT' : i18n.language;
  const say = (key: string, vars?: Record<string, unknown>) =>
    t(`map:pickingRules.${key}`, vars);

  const place =
    rule.name?.[i18n.language] ??
    rule.name?.en ??
    placeLabel(
      { kind: 'country', iso: rule.iso!, name: rule.iso!, continent: 'EU' },
      i18n.language,
      key => key
    );
  const unsure = rule.permit === 'unknown' || rule.permit === 'unclear';
  const { limit } = rule;
  const summary = [say(`permit.${rule.permit}`)];
  if (Array.isArray(limit)) {
    const [unit, unitDisplay] = UNITS[limit[1]];
    const amount = new Intl.NumberFormat(language, {
      style: 'unit',
      unit,
      unitDisplay,
    }).format(limit[0]);
    summary.push(say('upTo', { amount }));
  }

  const lines = unsure
    ? [say(`ask.${rule.permit}`)]
    : [
        say('ownUse'),
        ...(Array.isArray(limit) || rule.permit === 'banned'
          ? []
          : [say(`limit.${limit ?? 'unknown'}`)]),
      ];
  lines.push(...(rule.notes ?? []).map(note => noteText(note, t, language)));
  if (truffles) lines.push(say('truffles'));
  lines.push(say('reserves'));

  return (
    <Collapsible className='rounded-lg bg-muted'>
      <CollapsibleTrigger className='focus-ring group flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm'>
        <Gavel className='size-4 shrink-0 text-muted-foreground' />
        <span className='min-w-0 flex-1 leading-snug'>
          <span className='font-semibold'>{place}:</span> {summary.join(', ')}
        </span>
        <ChevronDown className='size-4 shrink-0 text-muted-foreground transition-transform duration-base group-data-[state=open]:rotate-180' />
      </CollapsibleTrigger>
      <CollapsibleContent className='flex flex-col gap-2 px-3 pb-3 text-sm leading-relaxed'>
        <ul className='list-disc space-y-1 pl-5'>
          {lines.map(line => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {rule.source ? (
          <a
            href={rule.source}
            target='_blank'
            rel='noopener noreferrer'
            className='focus-ring inline-flex min-h-11 items-center gap-1.5 self-start rounded-md font-medium text-primary-text underline-offset-4 hover:underline'
          >
            {say(rule.official ? 'official' : 'source')}
            <ExternalLink className='size-3.5' />
          </a>
        ) : null}
        <p className='text-xs text-muted-foreground'>
          {say('checked', { date: dayLabel(checked, language) })}
        </p>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * The mushroom picking rules where a map area lies: one line a region, for an
 * area on a border more than one, each opening to its details and its source.
 * Nothing where the app has no rule, and nothing until the files are in.
 */
export function PickingRules({
  feature,
  truffles,
}: {
  feature: GeoJSONFeature;
  /** Whether the area's list has truffles, which these rules leave out. */
  truffles?: boolean;
}) {
  const { t } = useTranslation('map');
  const [rules, setRules] = useState<Rules | null>(null);

  useEffect(() => {
    let current = true;
    loadPickingRules().then(
      loaded => current && setRules(loaded),
      () => {} // Offline and never loaded: the panel does without.
    );
    return () => {
      current = false;
    };
  }, []);

  const here = rules?.at(feature, new Date().toISOString().slice(0, 10)) ?? [];
  if (!rules || here.length === 0) return null;
  return (
    <section
      aria-label={t('pickingRules.title')}
      className='flex flex-col gap-2'
    >
      <h3 className='text-xs font-medium text-muted-foreground'>
        {t('pickingRules.title')}
      </h3>
      {here.map(([id, rule]) => (
        <RegionRules
          key={id}
          rule={rule}
          checked={rules.checked}
          truffles={truffles}
        />
      ))}
    </section>
  );
}
