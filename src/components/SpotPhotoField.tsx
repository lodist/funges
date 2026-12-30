import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { useSpotPhoto } from '@/hooks/use-spot-photo';
import { Camera, ImagePlus, X } from '@/lib/icons';
import { shrinkPhoto } from '@/lib/spot-photos';

/** The spot's one photo: taken now or chosen, shown, and taken off again. */
export function SpotPhotoField({
  photo,
  onChange,
  reading,
  setReading,
}: {
  photo: Blob | string | undefined;
  onChange: (photo: Blob | undefined) => void;
  /** A chosen photo is being read: saving waits for it. */
  reading: boolean;
  setReading: (reading: boolean) => void;
}) {
  const { t } = useTranslation('spots');
  const { t: tIdentify } = useTranslation('identify');
  const { t: tCommon } = useTranslation('common');
  const [failed, setFailed] = useState(false);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const url = useSpotPhoto(photo);
  // A computer would open the same file chooser for both.
  const hasCamera = window.matchMedia('(pointer: coarse)').matches;

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // the same photo can be picked again
    if (!file) return;
    setFailed(false);
    setReading(true);
    try {
      onChange(await shrinkPhoto(file));
    } catch {
      setFailed(true);
    }
    setReading(false);
  };

  return (
    <div
      role='group'
      aria-labelledby='spot-photo'
      className='flex flex-col gap-2'
    >
      <p
        id='spot-photo'
        className='text-sm leading-none font-medium text-foreground'
      >
        {t('form.photo')}
      </p>
      {reading || url === undefined ? (
        <SkeletonGroup label={tCommon('common.loading')}>
          <Skeleton className='h-44 rounded-card' />
        </SkeletonGroup>
      ) : url ? (
        <div className='relative'>
          <img
            src={url}
            alt=''
            className='h-44 w-full rounded-card bg-muted object-cover'
          />
          <Button
            type='button'
            variant='outline'
            size='icon'
            className='absolute top-2 right-2'
            aria-label={tIdentify('capture.removePhoto')}
            onClick={() => onChange(undefined)}
          >
            <X />
          </Button>
        </div>
      ) : (
        <div className='flex flex-wrap gap-2'>
          {hasCamera ? (
            <Button
              type='button'
              variant='outline'
              className='flex-1'
              onClick={() => camera.current?.click()}
            >
              <Camera />
              {tIdentify('capture.takePhoto')}
            </Button>
          ) : null}
          <Button
            type='button'
            variant='outline'
            className='flex-1'
            onClick={() => gallery.current?.click()}
          >
            <ImagePlus />
            {tIdentify('capture.choosePhoto')}
          </Button>
        </div>
      )}
      {failed ? (
        <p role='alert' className='text-sm text-destructive-text'>
          {t('form.photoFailed')}
        </p>
      ) : null}
      <input
        ref={camera}
        type='file'
        accept='image/*'
        capture='environment'
        className='sr-only'
        tabIndex={-1}
        aria-hidden='true'
        data-testid='spot-camera'
        onChange={event => void pick(event)}
      />
      <input
        ref={gallery}
        type='file'
        accept='image/*'
        className='sr-only'
        tabIndex={-1}
        aria-hidden='true'
        data-testid='spot-gallery'
        onChange={event => void pick(event)}
      />
    </div>
  );
}
