import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

/** The Data section's reports, in the order the tabs show them. */
export const DATA_REPORTS = [
  { id: 'conditions', to: '/data' },
  { id: 'seasons', to: '/data/seasons' },
  { id: 'year', to: '/data/mushroom-year' },
  { id: 'test', to: '/data/forecast-test' },
  { id: 'lifetime', to: '/data/since-you-were-born' },
] as const;
export type DataReport = (typeof DATA_REPORTS)[number]['id'];

/** The reports side by side, where all five fit in every language (French takes
 *  805px); `DataMenu` below that. DataHeader is the container they go by. */
export function DataTabs({ active }: { active: DataReport }) {
  const { t } = useTranslation(['common', 'reports']);

  return (
    // The Data page's segmented control, as links: the active tab a light
    // green halo with dark green text, the other readable green.
    <nav
      aria-label={t('common:data.tabs.label')}
      className='-mx-1 hidden items-center gap-1 p-1 @min-[52rem]:flex'
    >
      {DATA_REPORTS.map(tab => {
        const isActive = tab.id === active;
        return (
          <Link
            key={tab.id}
            to={tab.to}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'focus-ring shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
              isActive
                ? 'bg-happy-100 text-happy-900'
                : 'text-primary-text hover:text-happy-900 dark:hover:text-happy-100'
            )}
          >
            {t(`reports:tabs.${tab.id}`)}
          </Link>
        );
      })}
    </nav>
  );
}
