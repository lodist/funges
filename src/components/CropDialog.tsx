import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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
import { CROPS, huertaImage, type Crop } from '@/lib/huerta';
import { plain } from '@/lib/huerta-api';
import { Check, Search } from '@/lib/icons';
import { cn } from '@/lib/utils';

/** When a crop goes in, in words ("Sow now", "Plant in May"), and whether
 *  that is the time planned for. */
export type When = (crop: string) => { now: boolean; text: string };

/** Crops by photo, each with when it goes in, searched by name: one to pick,
 *  or with `picked` several to switch on and off. Those that go in at the
 *  time planned for come first, after the ones in `first`. */
export function CropDialog({
  open,
  onClose,
  title,
  text,
  crops = CROPS,
  first = [],
  when,
  picked,
  onPick,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  text?: string;
  crops?: readonly Crop[];
  first?: string[];
  when: When;
  picked?: string[];
  onPick: (crop: string) => void;
  /** Its buttons, under the list. */
  children?: ReactNode;
}) {
  const { t, i18n } = useTranslation('huerta');
  const [query, setQuery] = useState('');
  // Opened again: nothing searched yet.
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    if (open) setQuery('');
  }
  const q = plain(query);
  const place = (id: string) => (first.indexOf(id) + 1 || 99) - 1;
  const shown = crops
    .filter(
      c =>
        !q ||
        plain(t(`crops.${c.id}`)).includes(q) ||
        plain(c.scientific).includes(q)
    )
    .map(c => ({ ...c, when: when(c.id) }))
    .sort(
      (a, z) =>
        place(a.id) - place(z.id) ||
        Number(z.when.now) - Number(a.when.now) ||
        t(`crops.${a.id}`).localeCompare(t(`crops.${z.id}`), i18n.language)
    );
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        className='flex max-h-[85dvh] flex-col'
        {...(text ? {} : { 'aria-describedby': undefined })}
      >
        <DialogHeader>
          <DialogTitle className='pr-8'>{title}</DialogTitle>
          {text ? <DialogDescription>{text}</DialogDescription> : null}
        </DialogHeader>
        <div className='relative'>
          <Search className='pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground' />
          <Input
            type='search'
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={t('find.placeholder')}
            aria-label={t('find.placeholder')}
            className='pl-11'
          />
        </div>
        <ul className='-mx-2 min-h-0 flex-1 overflow-y-auto'>
          {shown.map(c => {
            const on = picked?.includes(c.id);
            return (
              <li key={c.id}>
                <button
                  type='button'
                  aria-pressed={picked ? on : undefined}
                  onClick={() => onPick(c.id)}
                  className={cn(
                    'focus-ring flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-muted',
                    on && 'bg-muted'
                  )}
                >
                  <img
                    src={huertaImage(`crops/${c.id}`)}
                    alt=''
                    loading='lazy'
                    className='size-10 shrink-0 rounded-lg object-cover'
                  />
                  <span className='min-w-0 flex-1'>
                    <span className='block font-medium text-foreground'>
                      {t(`crops.${c.id}`)}
                    </span>
                    <span
                      className={cn(
                        'block text-xs',
                        c.when.now
                          ? 'font-medium text-primary-text'
                          : 'text-muted-foreground'
                      )}
                    >
                      {c.when.text}
                    </span>
                  </span>
                  {picked ? (
                    <span
                      aria-hidden='true'
                      className={cn(
                        'grid size-6 shrink-0 place-items-center rounded-full',
                        on
                          ? 'bg-primary text-primary-foreground'
                          : 'border border-border'
                      )}
                    >
                      {on ? <Check className='size-4' /> : null}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        {shown.length ? null : (
          <p className='text-sm text-muted-foreground'>{t('map.noResults')}</p>
        )}
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** What is eaten, not grown for its flowers or dug in. */
const EDIBLE = CROPS.filter(c => c.kind !== 'flower' && c.kind !== 'cover');
/** What most kitchen gardens grow, at the top of the list. */
const FAVOURITES =
  'tomato lettuce courgette carrot potato strawberry green_beans cucumber pepper onion_sets peas garlic radish spinach basil parsley'.split(
    ' '
  );

/** "What do you like to eat?": the crops "Plan it for me" starts from. */
export function LikesDialog({
  open,
  likes,
  when,
  onClose,
  onPlan,
}: {
  open: boolean;
  likes: string[];
  when: When;
  onClose: () => void;
  /** Plan the garden from these. */
  onPlan: (likes: string[]) => void;
}) {
  const { t } = useTranslation('huerta');
  const [picked, setPicked] = useState(likes);
  // Opened again: from what the garden goes by now.
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    if (open) setPicked(likes);
  }
  return (
    <CropDialog
      open={open}
      onClose={onClose}
      title={t('planner.likes.title')}
      text={t('planner.likes.text')}
      crops={EDIBLE}
      first={FAVOURITES}
      when={when}
      picked={picked}
      onPick={crop =>
        setPicked(cur =>
          cur.includes(crop) ? cur.filter(c => c !== crop) : [...cur, crop]
        )
      }
    >
      <DialogFooter>
        <Button variant='outline' onClick={onClose}>
          {t('gardens.cancel')}
        </Button>
        <Button disabled={!picked.length} onClick={() => onPlan(picked)}>
          {t('planner.likes.plan', { count: picked.length })}
        </Button>
      </DialogFooter>
    </CropDialog>
  );
}
