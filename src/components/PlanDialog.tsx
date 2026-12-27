import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Check, Heart } from '@/lib/icons';
import type { PlanStyle } from '@/lib/planner';

const STYLES: PlanStyle[] = [
  'mixed',
  'veg',
  'vegFlowers',
  'fruit',
  'herbsFlowers',
];
const ROW =
  'focus-ring flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left font-medium text-foreground hover:bg-muted';

/** "Plan it for me": when for (now, or one of the next twelve months), then
 *  what to grow, which plans it. What they like is kept for the next plan,
 *  until reset. */
export function PlanDialog({
  open,
  onClose,
  ahead,
  months,
  onAhead,
  style,
  onLikes,
  onReset,
  onStyle,
}: {
  open: boolean;
  onClose: () => void;
  /** Months ahead to plan for; 0 is now. */
  ahead: number;
  /** The next months' names, the first one a month ahead; none before the
   *  place's calendar is known. */
  months: string[];
  onAhead: (k: number) => void;
  /** What the garden goes by now. */
  style: PlanStyle | 'likes';
  /** Asks what they like to eat. */
  onLikes: () => void;
  /** Forgets what they like; none before they have picked any. */
  onReset?: () => void;
  onStyle: (style: PlanStyle) => void;
}) {
  const { t } = useTranslation('huerta');
  const id = useId();
  const likes = useRef<HTMLButtonElement>(null);
  const tick = <Check aria-hidden className='size-4 text-primary-text' />;
  return (
    <Dialog open={open} onOpenChange={next => !next && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className='flex max-h-[85dvh] flex-col overflow-y-auto'
      >
        <DialogHeader>
          <DialogTitle className='pr-8'>{t('planner.auto')}</DialogTitle>
        </DialogHeader>
        <div className='flex items-center justify-between gap-3'>
          <span id={`${id}-when`} className='text-sm text-muted-foreground'>
            {t('planner.forLabel')}
          </span>
          <Select
            value={String(ahead)}
            onValueChange={v => onAhead(Number(v))}
            disabled={!months.length}
          >
            <SelectTrigger
              aria-labelledby={`${id}-when ${id}-month`}
              className='w-auto'
            >
              <span id={`${id}-month`}>
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='0'>{t('planner.timeline.now')}</SelectItem>
              {months.map((name, i) => (
                <SelectItem key={name} value={String(i + 1)}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div role='group' aria-labelledby={`${id}-what`}>
          <p id={`${id}-what`} className='mb-1 text-sm text-muted-foreground'>
            {t('planner.styleLabel')}
          </p>
          <ul className='-mx-2'>
            <li className='flex items-center'>
              <button
                ref={likes}
                type='button'
                aria-current={style === 'likes' || undefined}
                className={ROW}
                onClick={onLikes}
              >
                <Heart
                  aria-hidden
                  className='size-4 shrink-0 text-primary-text'
                />
                <span id={`${id}-likes`} className='flex-1'>
                  {t('planner.likes.choose')}
                </span>
              </button>
              {onReset ? (
                <Button
                  id={`${id}-reset`}
                  variant='link'
                  aria-labelledby={`${id}-reset ${id}-likes`}
                  className='px-2 text-xs'
                  onClick={() => {
                    onReset();
                    // It goes with what it cleared.
                    likes.current?.focus();
                  }}
                >
                  {t('planner.likes.reset')}
                </Button>
              ) : null}
              {/* In line with the other rows' ticks. */}
              {style === 'likes' ? <span className='pr-2'>{tick}</span> : null}
            </li>
            {STYLES.map(s => (
              <li key={s}>
                <button
                  type='button'
                  aria-current={style === s || undefined}
                  className={ROW}
                  onClick={() => onStyle(s)}
                >
                  <span className='flex-1'>{t(`planner.style.${s}`)}</span>
                  {style === s ? tick : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}
