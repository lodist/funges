import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { Round } from '@/lib/follow-on';
import { CROPS, huertaImage } from '@/lib/huerta';
import { ChevronRight } from '@/lib/icons';

const HOW = Object.fromEntries(CROPS.map(c => [c.id, c.how]));

/** What goes into a spot once its crop is out, and when: each a tap away from
 *  another choice. */
export function FollowOn({
  rounds,
  stop,
  onChoose,
}: {
  /** The spot's crops, the one in it first. */
  rounds: Round[];
  /** The gardener wants nothing after these. */
  stop?: boolean;
  /** Choose the `k`th crop after the first (0: the next one). */
  onChoose: (k: number) => void;
}) {
  const { t, i18n } = useTranslation('huerta');
  const next = rounds.slice(1);
  // The year too, once it is another one.
  const date = (day: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: 'numeric',
      month: 'long',
      ...(day.slice(0, 4) === rounds[0].from.slice(0, 4)
        ? {}
        : { year: 'numeric' }),
    }).format(new Date(`${day}T12:00:00`));
  return (
    <div>
      <h3 className='type-micro mb-2 text-muted-foreground'>
        {t('planner.then.title')}
      </h3>
      {next.length ? (
        <ul className='-mx-2 flex flex-col'>
          {next.map((r, k) => (
            <li key={`${r.crop}-${r.from}`}>
              <button
                type='button'
                aria-haspopup='dialog'
                onClick={() => onChoose(k)}
                className='focus-ring flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-muted'
              >
                <img
                  src={huertaImage(`crops/${r.crop}`)}
                  alt=''
                  className='size-10 shrink-0 rounded-lg object-cover'
                />
                <span className='min-w-0 flex-1 text-sm'>
                  <span className='block font-medium text-foreground'>
                    {t(`crops.${r.crop}`)}
                  </span>
                  <span className='block text-xs text-muted-foreground'>
                    {t(`planner.then.${HOW[r.crop]}`, { date: date(r.from) })}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden
                  className='size-4 shrink-0 text-muted-foreground'
                />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className='text-sm text-muted-foreground'>
            {t(stop ? 'planner.then.empty' : 'planner.then.none')}
          </p>
          <Button
            variant='link'
            className='h-auto min-h-11 p-0'
            onClick={() => onChoose(0)}
          >
            {t('planner.then.choose')}
          </Button>
        </>
      )}
    </div>
  );
}
