import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { SpotSpeciesPicker } from '@/components/SpotSpeciesPicker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useBestFix } from '@/hooks/use-best-fix';
import { useSpotText } from '@/hooks/use-spot-text';
import { Plus, Trash2, X } from '@/lib/icons';
import {
  NAME_LENGTH,
  NOTE_LENGTH,
  removeSpot,
  saveSpot,
  sortedDays,
  type Spot,
  type SpotSpecies,
} from '@/lib/spots';
import { forecastRegionForCoordinate } from '@/store/mapStore';

/** What the dialog is about: where the visitor stands, a place on the map, or
 *  a spot already saved. */
export type SpotTarget =
  { here: true } | { lat: number; lon: number } | { spot: Spot };

const today = () => new Date().toLocaleDateString('sv'); // YYYY-MM-DD, local

export function SpotDialog({
  target,
  onClose,
  onSaved,
}: {
  target: SpotTarget | null;
  onClose: () => void;
  onSaved?: (spot: Spot) => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={open => !open && onClose()}>
      {/* A stray tap beside the form would throw away what was typed; the X,
          Escape and Cancel still close it. */}
      <DialogContent onInteractOutside={event => event.preventDefault()}>
        {target ? (
          <SpotForm target={target} onClose={onClose} onSaved={onSaved} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function SpotForm({
  target,
  onClose,
  onSaved,
}: {
  target: SpotTarget;
  onClose: () => void;
  onSaved?: (spot: Spot) => void;
}) {
  const { t } = useTranslation('spots');
  const { t: tCommon } = useTranslation('common');
  const { speciesLabel } = useSpotText();
  const spot = 'spot' in target ? target.spot : null;
  const here = 'here' in target;
  const { fix, failed } = useBestFix(here);
  const place = spot ?? ('lat' in target ? target : fix);

  const [species, setSpecies] = useState<SpotSpecies[]>(spot?.species ?? []);
  const [name, setName] = useState(spot?.name ?? '');
  const [note, setNote] = useState(spot?.note ?? '');
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notSaved, setNotSaved] = useState(false);

  const keep = (action: () => void) => {
    try {
      action();
      onClose();
    } catch {
      setNotSaved(true);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!place) return;
    const { lat, lon } = place;
    keep(() => {
      const saved = saveSpot({ lat, lon, name, note, species }, spot?.id);
      onSaved?.(saved);
    });
  };
  const change = (index: number, found: string[]) =>
    setSpecies(all =>
      all.map((entry, i) => (i === index ? { ...entry, found } : entry))
    );

  return (
    <form onSubmit={submit} className='flex min-w-0 flex-col gap-5'>
      <DialogHeader className='px-8 sm:px-0 sm:pr-10'>
        <DialogTitle>{t(spot ? 'form.edit' : 'form.new')}</DialogTitle>
        <DialogDescription aria-live='polite'>
          {place ? (
            <>
              <span className='font-mono text-xs'>
                {`${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}`}
              </span>
              {fix ? (
                <span className='block'>
                  {t('form.accuracy', { metres: Math.ceil(fix.accuracy) })}
                </span>
              ) : null}
            </>
          ) : failed ? (
            <span className='text-destructive-text'>
              {t('form.noPosition')}
            </span>
          ) : (
            t('form.locating')
          )}
        </DialogDescription>
      </DialogHeader>

      <section aria-labelledby='spot-species' className='flex flex-col gap-3'>
        <h3 id='spot-species' className='text-sm font-medium text-foreground'>
          {t('form.species')}
        </h3>
        {species.length ? (
          <ul className='flex flex-col gap-2'>
            {species.map((entry, index) => (
              <li
                key={entry.id ?? `own:${entry.name}`}
                className='rounded-card bg-muted p-3'
              >
                <div className='flex items-center justify-between gap-2'>
                  <p className='min-w-0 text-sm font-semibold break-words text-foreground'>
                    {speciesLabel(entry)}
                  </p>
                  <Button
                    type='button'
                    variant='ghost'
                    size='icon'
                    className='-my-2 -mr-2'
                    aria-label={t('form.removeSpecies', {
                      species: speciesLabel(entry),
                    })}
                    onClick={() =>
                      setSpecies(all => all.filter((_, i) => i !== index))
                    }
                  >
                    <X />
                  </Button>
                </div>
                <FoundDays
                  days={entry.found}
                  onChange={found => change(index, found)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-sm text-muted-foreground'>
            {t('form.unknownHint')}
          </p>
        )}
        {picking ? (
          <SpotSpeciesPicker
            region={forecastRegionForCoordinate(
              place ? [place.lon, place.lat] : [0, 50]
            )}
            taken={species}
            onPick={picked => {
              // Saving where you stand means found today; a place marked on the
              // map from home does not.
              setSpecies(all => [
                ...all,
                { ...picked, found: here ? [today()] : [] },
              ]);
              setPicking(false);
            }}
          />
        ) : (
          <Button
            type='button'
            variant='outline'
            className='self-start'
            onClick={() => setPicking(true)}
          >
            <Plus />
            {t('form.addSpecies')}
          </Button>
        )}
      </section>

      <div className='flex flex-col gap-2'>
        <Label htmlFor='spot-name'>{t('form.name')}</Label>
        <Input
          id='spot-name'
          value={name}
          maxLength={NAME_LENGTH}
          autoComplete='off'
          placeholder={t('form.namePlaceholder')}
          onChange={event => setName(event.target.value)}
        />
      </div>
      <div className='flex flex-col gap-2'>
        <Label htmlFor='spot-note'>{t('form.note')}</Label>
        <Textarea
          id='spot-note'
          value={note}
          maxLength={NOTE_LENGTH}
          placeholder={t('form.notePlaceholder')}
          onChange={event => setNote(event.target.value)}
        />
      </div>

      {notSaved ? (
        <p role='alert' className='text-sm text-destructive-text'>
          {t('form.notSaved')}
        </p>
      ) : null}
      {deleting && spot ? (
        <div className='flex flex-col gap-3 rounded-card bg-muted p-4'>
          <p className='text-sm text-foreground'>{t('form.deleteText')}</p>
          <div className='flex flex-wrap justify-end gap-2'>
            <Button
              type='button'
              variant='outline'
              onClick={() => setDeleting(false)}
            >
              {tCommon('common.cancel')}
            </Button>
            <Button
              type='button'
              variant='destructive'
              onClick={() => keep(() => removeSpot(spot.id))}
            >
              <Trash2 />
              {t('form.delete')}
            </Button>
          </div>
        </div>
      ) : (
        <DialogFooter>
          {spot ? (
            <Button
              type='button'
              variant='ghost'
              className='text-destructive-text hover:text-destructive-text dark:hover:text-destructive-text sm:mr-auto'
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
              {t('form.delete')}
            </Button>
          ) : null}
          <Button type='button' variant='outline' onClick={onClose}>
            {tCommon('common.cancel')}
          </Button>
          <Button type='submit' disabled={!place}>
            {t('form.save')}
          </Button>
        </DialogFooter>
      )}
    </form>
  );
}

/** The days a species was found at the spot. */
function FoundDays({
  days,
  onChange,
}: {
  days: string[];
  onChange: (days: string[]) => void;
}) {
  const { t } = useTranslation('spots');
  const { dayLabel } = useSpotText();
  const [adding, setAdding] = useState<string | null>(null);
  const valid = adding !== null && adding !== '' && adding <= today();

  return (
    <div className='mt-2 flex flex-wrap items-center gap-2'>
      {days.map(day => (
        <span
          key={day}
          className='inline-flex items-center gap-1 rounded-full bg-card py-0.5 pr-0.5 pl-3 text-xs text-foreground'
        >
          {dayLabel(day)}
          <button
            type='button'
            aria-label={t('dates.remove', { date: dayLabel(day) })}
            onClick={() => onChange(days.filter(other => other !== day))}
            // 28px to the eye, 44px to the thumb.
            className='focus-ring relative grid size-7 place-items-center rounded-full before:absolute before:-inset-2 hover:bg-happy-50 dark:hover:bg-accent/50'
          >
            <X className='size-3' />
          </button>
        </span>
      ))}
      {adding === null ? (
        <Button
          type='button'
          variant='link'
          className='px-2 text-xs'
          onClick={() => setAdding(today())}
        >
          {t('dates.add')}
        </Button>
      ) : (
        <div className='flex w-full items-center gap-2'>
          <Input
            type='date'
            value={adding}
            max={today()}
            aria-label={t('dates.day')}
            onChange={event => setAdding(event.target.value)}
          />
          <Button
            type='button'
            variant='secondary'
            disabled={!valid}
            onClick={() => {
              onChange(sortedDays([...days, adding]));
              setAdding(null);
            }}
          >
            {t('dates.confirm')}
          </Button>
        </div>
      )}
    </div>
  );
}
