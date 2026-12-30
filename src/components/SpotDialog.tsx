import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { SpeciesPicture } from '@/components/SpotCard';
import { SpotPhotoField } from '@/components/SpotPhotoField';
import { SpotSpeciesPicker } from '@/components/SpotSpeciesPicker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { getSpeciesById } from '@/data/species';
import { useBestFix } from '@/hooks/use-best-fix';
import { useSpotText } from '@/hooks/use-spot-text';
import { ArrowLeft, Calendar, MapPin, Trash2 } from '@/lib/icons';
import {
  localDay,
  NOTE_LENGTH,
  removeSpot,
  saveSpot,
  type Spot,
} from '@/lib/spots';
import { forecastRegionForCoordinate } from '@/store/mapStore';

/** What the dialog is about: where the visitor stands, a place on the map, or
 *  a spot already saved. */
export type SpotTarget =
  { here: true } | { lat: number; lon: number } | { spot: Spot };

export function SpotDialog({
  target,
  onClose,
  onSaved,
}: {
  target: SpotTarget | null;
  onClose: () => void;
  onSaved?: (spot: Spot) => void;
}) {
  /** The species list has taken the form's place. */
  const [picking, setPicking] = useState(false);
  const close = () => {
    setPicking(false);
    onClose();
  };
  return (
    <Dialog open={target !== null} onOpenChange={open => !open && close()}>
      <DialogContent
        className='sm:max-w-md'
        // A stray tap beside the form would throw away what was typed; the X
        // and Escape still close it.
        onInteractOutside={event => event.preventDefault()}
        onEscapeKeyDown={event => {
          if (!picking) return;
          event.preventDefault();
          setPicking(false);
        }}
        // The species list has no description of its own.
        {...(picking ? { 'aria-describedby': undefined } : {})}
      >
        {target ? (
          <SpotForm
            target={target}
            picking={picking}
            setPicking={setPicking}
            onClose={close}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function SpotForm({
  target,
  picking,
  setPicking,
  onClose,
  onSaved,
}: {
  target: SpotTarget;
  picking: boolean;
  setPicking: (picking: boolean) => void;
  onClose: () => void;
  onSaved?: (spot: Spot) => void;
}) {
  const { t } = useTranslation('spots');
  const { t: tCommon } = useTranslation('common');
  const { speciesLabel } = useSpotText();
  const spot = 'spot' in target ? target.spot : null;
  const { fix, failed } = useBestFix('here' in target);
  const place = spot ?? ('lat' in target ? target : fix);

  const [species, setSpecies] = useState(spot?.species ?? null);
  const [found, setFound] = useState(spot?.found ?? localDay());
  const [note, setNote] = useState(spot?.note ?? '');
  const [photo, setPhoto] = useState<Blob | string | undefined>(spot?.photo);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notSaved, setNotSaved] = useState(false);

  const keep = async (action: () => Promise<void>) => {
    setSaving(true);
    try {
      await action();
      onClose();
    } catch {
      setNotSaved(true);
      setSaving(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!place || saving) return;
    const { lat, lon } = place;
    void keep(async () => {
      const saved = await saveSpot(
        { lat, lon, species, found, note, photo },
        spot?.id
      );
      onSaved?.(saved);
    });
  };

  if (picking)
    return (
      <>
        <DialogHeader className='-my-2.5 flex-row items-center gap-1 pr-12 text-left'>
          <Button
            variant='ghost'
            size='icon'
            className='-ml-3 shrink-0'
            aria-label={tCommon('common.back')}
            onClick={() => setPicking(false)}
          >
            <ArrowLeft />
          </Button>
          <DialogTitle>{t('form.species')}</DialogTitle>
        </DialogHeader>
        <SpotSpeciesPicker
          region={forecastRegionForCoordinate(
            place ? [place.lon, place.lat] : [0, 50]
          )}
          current={species}
          onPick={picked => {
            setSpecies(picked);
            setPicking(false);
          }}
        />
      </>
    );

  const scientificName = species?.id
    ? getSpeciesById(species.id)?.scientificName
    : undefined;
  return (
    <form onSubmit={submit} className='flex min-w-0 flex-col gap-5'>
      <DialogHeader className='pr-12 text-left'>
        <DialogTitle>{t(spot ? 'form.edit' : 'form.new')}</DialogTitle>
        <DialogDescription aria-live='polite' className='flex gap-2'>
          <MapPin className='mt-0.5 size-4 shrink-0 text-primary-text' />
          {place ? (
            <span>
              <span className='tabular-nums'>
                {`${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}`}
              </span>
              {fix ? (
                <span className='block'>
                  {t('form.accuracy', { metres: Math.ceil(fix.accuracy) })}
                </span>
              ) : null}
            </span>
          ) : failed ? (
            <span className='text-destructive-text'>
              {t('form.noPosition')}
            </span>
          ) : (
            <span>{t('form.locating')}</span>
          )}
        </DialogDescription>
      </DialogHeader>

      {/* The find itself: its photo and name, the whole tile to change it. */}
      <button
        type='button'
        onClick={() => setPicking(true)}
        className='focus-ring flex min-h-28 w-full items-stretch overflow-hidden rounded-card bg-muted text-left elevation-raised elevation-interactive'
      >
        <SpeciesPicture species={species} className='w-28' />
        <span className='flex min-w-0 flex-1 flex-col justify-center px-4 py-3'>
          <span className='font-display text-lg leading-snug font-semibold break-words text-foreground'>
            {species ? speciesLabel(species) : t('form.species')}
          </span>
          <span className='text-sm break-words text-muted-foreground'>
            {species
              ? scientificName && <i>{scientificName}</i>
              : t('form.unknownHint')}
          </span>
          <span className='mt-1.5 text-sm font-medium text-primary-text'>
            {t(species ? 'form.changeSpecies' : 'form.addSpecies')}
          </span>
        </span>
      </button>

      <div className='flex flex-col gap-2'>
        <Label htmlFor='spot-found'>{t('form.found')}</Label>
        <div className='relative'>
          <Calendar className='pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-primary-text' />
          <Input
            id='spot-found'
            type='date'
            required
            max={localDay()}
            value={found}
            onChange={event => setFound(event.target.value)}
            // The browser's own icon, unseen, covers the field: a tap anywhere
            // opens the calendar.
            className='pl-11 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-date-and-time-value]:text-left'
          />
        </div>
      </div>
      <div className='flex flex-col gap-2'>
        <Label htmlFor='spot-note'>{t('form.note')}</Label>
        <Textarea
          id='spot-note'
          value={note}
          maxLength={NOTE_LENGTH}
          placeholder={t('form.notePlaceholder')}
          onChange={event => setNote(event.target.value)}
          className='min-h-24'
        />
      </div>

      <SpotPhotoField
        photo={photo}
        onChange={setPhoto}
        reading={readingPhoto}
        setReading={setReadingPhoto}
      />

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
              disabled={saving}
              onClick={() => void keep(() => removeSpot(spot.id))}
            >
              <Trash2 />
              {t('form.delete')}
            </Button>
          </div>
        </div>
      ) : (
        <div className='flex flex-col gap-2'>
          <Button
            type='submit'
            size='lg'
            disabled={!place || saving || readingPhoto}
          >
            {t('form.save')}
          </Button>
          {spot ? (
            <Button
              type='button'
              variant='ghost'
              className='text-destructive-text hover:text-destructive-text dark:hover:text-destructive-text'
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
              {t('form.delete')}
            </Button>
          ) : null}
        </div>
      )}
    </form>
  );
}
