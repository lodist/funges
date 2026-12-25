import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { DATA_REPORTS, type DataReport } from '@/components/DataTabs';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ChevronDown } from '@/lib/icons';

/** The reports as a menu, where `DataTabs` has no room for its five tabs. */
export function DataMenu({ active }: { active: DataReport }) {
  const { t } = useTranslation(['common', 'reports']);
  const navigate = useNavigate();
  const name = (id: DataReport) => t(`reports:tabs.${id}`);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant='secondary'
          className='@min-[52rem]:hidden'
          aria-label={`${t('common:data.tabs.label')}: ${name(active)}`}
        >
          {name(active)}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='min-w-56'>
        <DropdownMenuRadioGroup
          value={active}
          onValueChange={id => {
            const report = DATA_REPORTS.find(r => r.id === id);
            if (report) void navigate({ to: report.to });
          }}
        >
          {DATA_REPORTS.map(({ id }) => (
            // A thumb's height: this menu is the phone's.
            <DropdownMenuRadioItem key={id} value={id} className='min-h-11'>
              {name(id)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
