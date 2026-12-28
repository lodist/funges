import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useLocate } from '@/hooks/use-locate';
import type { Place } from '@/lib/huerta-api';
import { Check, Heart, MapPinned, Navigation } from '@/lib/icons';
import { cn } from '@/lib/utils';

const HIDDEN = 'huerta-guide-hidden';
const STEPS = ['place', 'plan', 'sow'] as const;

/** My garden's first steps, until something is sown: where the garden is,
 *  its beds (filled for now at the place, for the `month` things go in again,
 *  or `empty`), then sowing and ticking off. `done` says whether the first two
 *  are: the beds once the gardener kept or changed them (`onKeep`), or had
 *  them planned from what they like to eat (`onLikes`). The place is
 *  the device's position (`onPlace`) or a spot found on the map. "Hide" keeps
 *  it away on this device, for gardeners who know their way. */
export function GardenGuide({
  done,
  empty,
  month,
  onLikes,
  onKeep,
  onPlace,
}: {
  done: [boolean, boolean];
  empty: boolean;
  /** The month the beds are planned for, when it is not this one. */
  month?: string;
  onLikes: () => void;
  onKeep: () => void;
  onPlace: (place: Place) => void;
}) {
  const { t } = useTranslation('huerta');
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDDEN) === '1';
    } catch {
      return false;
    }
  });
  const { locate, locating, failed } = useLocate(onPlace);
  if (hidden) return null;
  const current = done[0] ? (done[1] ? 2 : 1) : 0;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(HIDDEN, '1');
    } catch {
      // Blocked storage: hidden for this visit only.
    }
  };
  return (
    <section
      aria-labelledby='garden-guide'
      className='rounded-card bg-card p-3 elevation-raised sm:p-5'
    >
      <div className='flex items-center justify-between gap-3'>
        <h2
          id='garden-guide'
          className='text-base font-semibold text-foreground'
        >
          <span className='max-sm:sr-only'>{t('guide.title')}</span>
          {/* On a phone only the current step shows, named here. */}
          <span className='mr-2 sm:hidden'>
            {t(`guide.${STEPS[current]}.title`)}
          </span>
          <span className='text-sm font-normal whitespace-nowrap text-muted-foreground sm:hidden'>
            {t('guide.step', { n: current + 1 })}
          </span>
        </h2>
        <Button variant='ghost' onClick={hide}>
          {t('guide.hide')}
        </Button>
      </div>
      <ol className='flex flex-col gap-2 sm:mt-3 sm:flex-row sm:gap-3'>
        {STEPS.map((step, i) => {
          const ok = i < 2 && done[i];
          const now = i === current;
          return (
            <li
              key={step}
              aria-current={now ? 'step' : undefined}
              className={cn(
                'flex gap-3 rounded-lg sm:p-3',
                // The current step takes the width, so it stays low.
                now ? 'sm:flex-1 sm:bg-muted' : 'max-sm:hidden'
              )}
            >
              <span
                className={cn(
                  // On a phone the step's number is in the heading.
                  'grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold max-sm:hidden',
                  ok
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border text-foreground'
                )}
              >
                {ok ? <Check className='size-4' /> : i + 1}
              </span>
              <span className='min-w-0'>
                <span
                  className={cn(
                    'block font-medium max-sm:hidden',
                    now ? 'text-foreground' : 'text-muted-foreground'
                  )}
                >
                  {t(`guide.${step}.title`)}
                </span>
                {now ? (
                  <span className='mt-0.5 block text-sm text-muted-foreground'>
                    {step === 'plan' && empty
                      ? t('guide.plan.empty')
                      : step === 'plan' && month
                        ? t('guide.plan.later', { month })
                        : t(`guide.${step}.text`)}
                  </span>
                ) : null}
                {now && step === 'plan' ? (
                  <span className='mt-2 flex flex-wrap gap-1.5 sm:gap-2'>
                    <Button className='max-sm:px-3' onClick={onLikes}>
                      <Heart className='size-4' />
                      {t('planner.likes.choose')}
                    </Button>
                    {empty ? null : (
                      <Button
                        variant='outline'
                        className='max-sm:px-3'
                        onClick={onKeep}
                      >
                        {t('guide.plan.keep')}
                      </Button>
                    )}
                  </span>
                ) : null}
                {now && step === 'place' ? (
                  <span className='mt-2 flex flex-wrap gap-2'>
                    <Button onClick={locate} disabled={locating}>
                      <Navigation className='size-4' />
                      {locating ? t('picker.locating') : t('picker.locate')}
                    </Button>
                    <Button asChild variant='outline'>
                      <Link to='/huerta/map'>
                        <MapPinned className='size-4' />
                        {t('guide.place.action')}
                      </Link>
                    </Button>
                  </span>
                ) : null}
                {now && step === 'place' && failed ? (
                  <span
                    role='alert'
                    className='mt-1 block text-sm text-destructive-text'
                  >
                    {t('guide.place.failed')}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
