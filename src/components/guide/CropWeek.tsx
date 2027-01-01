import { useTranslation } from 'react-i18next';
import { MonthCell } from '@/components/MonthCell';
import {
  cropReasons,
  weekday,
  type Crop,
  type CropNeeds,
  type PlaceAdvice,
} from '@/lib/huerta';
import type { CropYear } from '@/lib/huerta-api';
import { Check, Clock } from '@/lib/icons';
import { shownPlace } from '@/lib/place-names';
import { cn } from '@/lib/utils';
import { GuidePart } from './GuidePart';

/** Whether the crop goes in this week at the reader's garden, and why. On the
 *  page's scene. */
export function CropWeek({
  crop,
  advice,
  need,
}: {
  crop: Crop;
  advice: PlaceAdvice;
  need?: CropNeeds;
}) {
  const { t, i18n } = useTranslation('huerta');
  const status = advice.crops[crop.id];
  return (
    <section className='flex flex-col gap-2'>
      <p className='text-sm text-happy-100'>
        {t('sheet.week', { place: shownPlace(advice) })}
        {advice.offline ? ` · ${t('offlineShort')}` : null}
      </p>
      <p className='text-2xl font-semibold'>
        {status === 'now' ? t(`sheet.${crop.how}Now`) : t(`status.${status}`)}
      </p>
      <ul className='flex flex-col gap-1.5'>
        {cropReasons(status, advice, need).map(reason => {
          const Icon = reason.ok ? Check : Clock;
          return (
            <li key={reason.key} className='flex gap-2'>
              <Icon
                aria-hidden='true'
                className={cn(
                  'mt-1 size-4 shrink-0',
                  reason.ok ? 'text-happy-300' : 'text-happy-100'
                )}
              />
              <span>
                {t(
                  `sheet.why.${reason.key}`,
                  reason.key === 'frostLater'
                    ? {
                        night: weekday(
                          String(reason.values?.night),
                          i18n.language
                        ),
                      }
                    : reason.values
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Its months at the garden: sowing dark, harvest light, this month ringed. */
export function CropMonths({ year, place }: { year: CropYear; place: string }) {
  const { t, i18n } = useTranslation('huerta');
  const thisMonth = new Date().getMonth();
  const letter = new Intl.DateTimeFormat(i18n.language, { month: 'narrow' });
  const name = new Intl.DateTimeFormat(i18n.language, { month: 'long' });
  const said = (mask: number) =>
    Array.from({ length: 12 }, (_, m) => m)
      .filter(m => (mask >> m) & 1)
      .map(m => name.format(new Date(2026, m, 1)))
      .join(', ');
  return (
    <GuidePart title={t('sheet.year', { place })}>
      <ol aria-hidden='true' className='grid grid-cols-12 gap-1 sm:gap-2'>
        {Array.from({ length: 12 }, (_, m) => (
          <li key={m} className='flex flex-col items-center gap-2'>
            <MonthCell
              sow={Boolean((year.sow >> m) & 1)}
              harvest={Boolean((year.harvest >> m) & 1)}
              now={m === thisMonth}
              className='h-3 rounded-full'
            />
            <span
              className={cn(
                'text-sm',
                m === thisMonth
                  ? 'font-semibold text-foreground'
                  : 'text-muted-foreground'
              )}
            >
              {letter.format(new Date(2026, m, 1))}
            </span>
          </li>
        ))}
      </ol>
      <p className='flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground'>
        <span className='flex items-center gap-2'>
          <MonthCell
            sow
            harvest={false}
            now={false}
            className='h-3 w-5 rounded-full'
          />
          {t('year.sow')}
        </span>
        {year.harvest ? (
          <span className='flex items-center gap-2'>
            <MonthCell
              sow={false}
              harvest
              now={false}
              className='h-3 w-5 rounded-full'
            />
            {t('year.harvest')}
          </span>
        ) : null}
      </p>
      {/* The strip is drawn for the eye; the months are said in words. */}
      <p className='sr-only'>
        {t('year.sow')}: {said(year.sow)}.{' '}
        {year.harvest ? `${t('year.harvest')}: ${said(year.harvest)}.` : ''}
      </p>
    </GuidePart>
  );
}
