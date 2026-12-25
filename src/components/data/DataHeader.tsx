import { useTranslation } from 'react-i18next';
import { DataTabs, type DataReport } from '@/components/DataTabs';
import { DataMenu } from './DataMenu';

/** The section's name and its reports in one line, so each report's scene
 *  starts at the top of the screen. The h1 is the report's own. */
export function DataHeader({ active }: { active: DataReport }) {
  const { t } = useTranslation('sidebar');
  return (
    <div className='@container'>
      <div className='flex flex-wrap items-center justify-between gap-x-6 gap-y-2 @min-[52rem]:justify-start'>
        <p className='font-display text-3xl leading-tight font-semibold text-foreground'>
          {t('data')}
        </p>
        <DataMenu active={active} />
        <DataTabs active={active} />
      </div>
    </div>
  );
}
