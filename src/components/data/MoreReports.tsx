import { memo } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { DATA_REPORTS, type DataReport } from '@/components/DataTabs';
import { ArrowRight } from '@/lib/icons';
import styles from './Report.module.scss';

/** The next two reports, at the foot of each: the section reads on. */
export const MoreReports = memo(function MoreReports({
  after,
}: {
  after: DataReport;
}) {
  const { t } = useTranslation('reports');
  const at = DATA_REPORTS.findIndex(r => r.id === after);
  const next = [1, 2].map(
    step => DATA_REPORTS[(at + step) % DATA_REPORTS.length]
  );
  return (
    <nav className={styles.more} aria-label={t('more.label')}>
      {next.map((report, i) => (
        <Link
          key={report.id}
          to={report.to}
          className={`${i ? styles.sandy : styles.green} focus-ring`}
        >
          <strong>
            {t(`more.${report.id}.title`)}
            <ArrowRight />
          </strong>
          <span>{t(`more.${report.id}.text`)}</span>
        </Link>
      ))}
    </nav>
  );
});
