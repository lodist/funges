import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CropDialog, type When } from '@/components/CropDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { SegmentedControl } from '@/components/SegmentedControl';
import { GUIDES } from '@/lib/crop-guides';
import {
  addLine,
  addRounds,
  arrange,
  cropLines,
  dropLine,
  freeSections,
  growLine,
  lastOf,
  nextFree,
  resizeLine,
  shrinkLine,
  type CropLine,
} from '@/lib/crop-plan';
import { huertaImage } from '@/lib/huerta';
import { LayoutGrid, Minus, MoreHorizontal, Plus, Repeat } from '@/lib/icons';
import { fit, type Plan, type Section } from '@/lib/planner';

// The usual gaps between sowings; more would not fit a phone's dialog.
const WEEKS = [2, 3, 4] as const;
const MAX_ROUNDS = 8;

/**
 * The garden by crop, beside its drawing: one line per crop and the day it
 * goes in, with how much of it there is and when it is ready. A planned
 * line grows or shrinks a section at a time (into the free section touching
 * it), is sown again in rounds, or comes out of the plan; what is in the
 * ground is changed in its own panel. Arrange lays every crop in one piece
 * (lib/crop-plan). The way to plan a field, where a section at a time is
 * hundreds of taps.
 */
export function CropList({
  plan,
  when,
  dayOf,
  today,
  readyOf,
  thenOf,
  onSections,
  onShow,
}: {
  plan: Plan;
  /** When a crop goes in, in words. */
  when: When;
  /** The day a crop added now goes in: the one planned for, or its next. */
  dayOf: (crop: string) => string;
  today: string;
  /** The day a section's crop is ready, YYYY-MM-DD; null when not known. */
  readyOf: (index: number) => string | null;
  /** What follows a line's crop in its sections, in words; null: nothing. */
  thenOf: (ids: number[]) => string | null;
  /** The plan's sections changed (one Undo step). */
  onSections: (sections: Section[]) => void;
  /** A line's sections, selected on the drawing. */
  onShow: (ids: number[]) => void;
}) {
  const { t, i18n } = useTranslation('huerta');
  const [adding, setAdding] = useState(false);
  const [rounds, setRounds] = useState<CropLine | null>(null);
  const { sections, garden } = plan;
  const open = garden.ground === 'rows';
  const name = (crop: string) => t(`crops.${crop}`);
  const lines = cropLines(sections).sort(
    (a, z) =>
      name(a.crop).localeCompare(name(z.crop), i18n.language) ||
      (a.day ?? '').localeCompare(z.day ?? '')
  );
  const date = (day: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: 'numeric',
      month: 'short',
    }).format(new Date(`${day}T12:00:00`));
  const room = nextFree(sections, []) !== null;
  const freeCount = freeSections(sections);

  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-col gap-2'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <h2 className='text-base font-semibold text-foreground'>
            {t('planner.list.title')}
          </h2>
          <div className='flex flex-wrap gap-2'>
            <Button
              variant='outline'
              disabled={lines.length < 2}
              onClick={() =>
                onSections(
                  arrange(sections, {
                    north: garden.north,
                    past: plan.past,
                    today,
                  })
                )
              }
            >
              <LayoutGrid className='size-4' />
              {t('planner.list.arrange')}
            </Button>
            <Button disabled={!room} onClick={() => setAdding(true)}>
              <Plus className='size-4' />
              {t('planner.list.add')}
            </Button>
          </div>
        </div>
        <p className='text-xs text-muted-foreground'>
          {room ? t('planner.list.hint') : t('planner.list.full')}
        </p>
      </div>

      {lines.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          {t('planner.list.empty')}
        </p>
      ) : (
        <ul className='flex flex-col'>
          {lines.map(line => {
            const plants = line.ids.reduce(
              (n, i) => n + (fit(sections[i], open)?.count ?? 0),
              0
            );
            const area = line.ids.reduce((sum, i) => {
              const s = sections[i];
              return sum + (s.x1 - s.x0) * (s.y1 - s.y0);
            }, 0);
            // Eaten fresh, the guides' plants a person, middle of the range.
            const fresh = GUIDES[line.crop]?.perPerson?.fresh;
            const people = fresh
              ? Math.floor(plants / ((fresh[0] + fresh[1]) / 2))
              : 0;
            const ready = readyOf(line.ids[0]);
            const goes = line.planted
              ? t('planner.list.inSince', { date: date(line.day!) })
              : line.day
                ? t('planner.list.goesIn', { date: date(line.day) })
                : t('planner.list.goesNow');
            return (
              <li
                key={`${line.crop}|${line.planted}|${line.day}`}
                className='flex gap-3 border-t border-border py-3 first:border-t-0 first:pt-0'
              >
                <img
                  src={huertaImage(`crops/${line.crop}`)}
                  alt=''
                  className='size-11 shrink-0 rounded-lg object-cover'
                />
                <div className='flex min-w-0 flex-1 flex-col gap-1'>
                  <div className='flex items-center justify-between gap-2'>
                    <button
                      type='button'
                      onClick={() => onShow(line.ids)}
                      className='focus-ring min-h-11 min-w-0 rounded-md text-left font-medium text-foreground hover:text-primary-text'
                    >
                      {name(line.crop)}
                    </button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant='ghost'
                          size='icon'
                          aria-label={t('planner.list.menu', {
                            crop: name(line.crop),
                          })}
                        >
                          <MoreHorizontal className='size-4' />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align='end'>
                        <DropdownMenuItem onSelect={() => onShow(line.ids)}>
                          {t('planner.list.show')}
                        </DropdownMenuItem>
                        {line.planted ? null : (
                          <>
                            <DropdownMenuItem
                              disabled={!room}
                              onSelect={() => setRounds(line)}
                            >
                              <Repeat className='size-4' />
                              {t('planner.list.rounds')}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onSelect={() =>
                                onSections(dropLine(sections, line))
                              }
                            >
                              {t('planner.list.remove')}
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <p className='-mt-2 text-xs text-muted-foreground'>
                    {[
                      t('planner.list.sections', { count: line.ids.length }),
                      t('planner.list.area', {
                        value: Math.round(area * 10) / 10,
                      }),
                      plants
                        ? t('planner.list.plants', { count: plants })
                        : null,
                      people > 0
                        ? t('planner.list.feeds', { count: people })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {/* The stepper beside the dates, or under them where
                      they would wrap (a phone). */}
                  <div className='flex flex-wrap items-center justify-between gap-x-2'>
                    <p className='min-w-0 flex-1 basis-36 text-xs text-muted-foreground'>
                      {ready
                        ? `${goes} · ${t('planner.list.ready', { date: date(ready) })}`
                        : goes}
                      {thenOf(line.ids) ? (
                        <span className='block'>{thenOf(line.ids)}</span>
                      ) : null}
                    </p>
                    {line.planted ? null : (
                      <div className='flex shrink-0 items-center'>
                        <Button
                          variant='outline'
                          size='icon'
                          aria-label={t('planner.list.less')}
                          disabled={lastOf(sections, line.ids) === null}
                          onClick={() => onSections(shrinkLine(sections, line))}
                        >
                          <Minus className='size-4' />
                        </Button>
                        <CountInput
                          value={line.ids.length}
                          max={line.ids.length + freeCount}
                          label={t('planner.list.count', {
                            crop: name(line.crop),
                          })}
                          onCommit={n =>
                            onSections(resizeLine(sections, line, n))
                          }
                        />
                        <Button
                          variant='outline'
                          size='icon'
                          aria-label={t('planner.list.more')}
                          disabled={!room}
                          onClick={() => onSections(growLine(sections, line))}
                        >
                          <Plus className='size-4' />
                        </Button>
                        {/* All the free ground at once, not a tap a section. */}
                        <Button
                          variant='ghost'
                          className='px-2 text-xs'
                          disabled={!room}
                          aria-label={t('planner.list.maxLabel', {
                            count: line.ids.length + freeCount,
                          })}
                          title={t('planner.list.maxLabel', {
                            count: line.ids.length + freeCount,
                          })}
                          onClick={() =>
                            onSections(
                              resizeLine(
                                sections,
                                line,
                                line.ids.length + freeCount
                              )
                            )
                          }
                        >
                          {t('planner.list.max')}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <CropDialog
        open={adding}
        onClose={() => setAdding(false)}
        title={t('planner.list.addTitle')}
        text={t('planner.list.addText')}
        when={when}
        onPick={crop => {
          const added = addLine(sections, crop, dayOf(crop), garden.north);
          if (added) onSections(added.sections);
          setAdding(false);
        }}
      />
      <Rounds
        line={rounds}
        dayOf={dayOf}
        onClose={() => setRounds(null)}
        onAdd={(every, times) => {
          if (!rounds) return 1;
          const done = addRounds(sections, rounds, every, times, today);
          onSections(done.sections);
          return done.rounds;
        }}
      />
    </div>
  );
}

/** A line's sections as a number to type: applied on Enter or on leaving
 *  it, between 1 and `max`; past `max`, back to it at once. */
function CountInput({
  value,
  max,
  label,
  onCommit,
}: {
  value: number;
  max: number;
  label: string;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [shown, setShown] = useState(value);
  // Changed from outside (the stepper, Max, Undo): the field follows.
  if (shown !== value) {
    setShown(value);
    setDraft(String(value));
  }
  const commit = () => {
    const n = Math.min(max, Math.max(1, Math.round(Number(draft)) || value));
    setDraft(String(n));
    if (n !== value) onCommit(n);
  };
  return (
    <Input
      type='number'
      inputMode='numeric'
      min={1}
      max={max}
      value={draft}
      aria-label={label}
      onChange={event =>
        setDraft(
          Number(event.target.value) > max ? String(max) : event.target.value
        )
      }
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
      onBlur={commit}
      className='h-11 w-16 px-2 text-center tabular-nums'
    />
  );
}

/** A line sown again in rounds: every so many weeks, so many times. */
function Rounds({
  line,
  dayOf,
  onClose,
  onAdd,
}: {
  line: CropLine | null;
  dayOf: (crop: string) => string;
  onClose: () => void;
  /** Adds the rounds; how many there was room for (the line counted). */
  onAdd: (every: number, times: number) => number;
}) {
  const { t, i18n } = useTranslation('huerta');
  const [every, setEvery] = useState<number>(3);
  const [times, setTimes] = useState(4);
  const [fitted, setFitted] = useState<number | null>(null);
  const first = line ? (line.day ?? dayOf(line.crop)) : '2000-01-01';
  const dates = Array.from({ length: times }, (_, r) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: 'numeric',
      month: 'short',
    }).format(new Date(Date.parse(`${first}T12:00:00`) + r * every * 7 * 864e5))
  );
  const close = () => {
    setFitted(null);
    onClose();
  };
  return (
    <Dialog open={line !== null} onOpenChange={next => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className='pr-8'>
            {line
              ? t('planner.list.roundsTitle', {
                  crop: t(`crops.${line.crop}`),
                })
              : null}
          </DialogTitle>
          <DialogDescription>{t('planner.list.roundsText')}</DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-4'>
          <div className='flex flex-col gap-1'>
            <span className='text-sm text-muted-foreground'>
              {t('planner.list.every')}
            </span>
            <SegmentedControl
              label={t('planner.list.every')}
              options={WEEKS.map(w => ({
                value: w,
                label: t('planner.list.weeks', { count: w }),
              }))}
              value={every}
              onChange={setEvery}
            />
          </div>
          <div className='flex items-center gap-3'>
            <span className='text-sm text-muted-foreground'>
              {t('planner.list.times')}
            </span>
            <Button
              variant='outline'
              size='icon'
              aria-label={t('planner.list.fewer')}
              disabled={times <= 2}
              onClick={() => setTimes(n => n - 1)}
            >
              <Minus className='size-4' />
            </Button>
            <span className='min-w-6 text-center font-medium tabular-nums'>
              {times}
            </span>
            <Button
              variant='outline'
              size='icon'
              aria-label={t('planner.list.moreRounds')}
              disabled={times >= MAX_ROUNDS}
              onClick={() => setTimes(n => n + 1)}
            >
              <Plus className='size-4' />
            </Button>
          </div>
          <p className='text-sm text-foreground'>
            {t('planner.list.dates', { dates: dates.join(', ') })}
          </p>
          {fitted !== null && fitted < times ? (
            <p role='status' className='text-sm text-destructive-text'>
              {t('planner.list.room', { count: fitted })}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          {fitted !== null ? (
            // Added as many as there was room for: nothing more to add.
            <Button onClick={close}>{t('map.close')}</Button>
          ) : (
            <>
              <Button variant='outline' onClick={close}>
                {t('gardens.cancel')}
              </Button>
              <Button
                onClick={() => {
                  const made = onAdd(every, times);
                  if (made < times) setFitted(made);
                  else close();
                }}
              >
                <Repeat className='size-4' />
                {t('planner.list.addRounds')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
