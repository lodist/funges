import { use, type ReactNode } from 'react';
import report from '@/components/data/Report.module.scss';
import { cn } from '@/lib/utils';
import styles from './Guide.module.scss';
import { OnPage } from './on-page';

/** A part of a species' or crop's sheet under its heading; on its own page the
 *  heading stands beside it, as in the data reports. */
export function GuidePart({
  title,
  children,
  warning = false,
}: {
  title: ReactNode;
  children: ReactNode;
  /** In the notice's colours: what could poison someone. */
  warning?: boolean;
}) {
  if (use(OnPage))
    return (
      <section className={cn(report.section, warning && styles.warning)}>
        <div className={report.intro}>
          <h2>{title}</h2>
        </div>
        <div className={cn(report.body, 'flex flex-col gap-4')}>{children}</div>
      </section>
    );
  return (
    <section
      className={cn(
        'flex flex-col gap-3',
        warning &&
          'rounded-lg bg-status-warning-background p-4 text-status-warning-text ring-2 ring-status-warning-border/60'
      )}
    >
      <h2 className='text-base font-semibold'>{title}</h2>
      {children}
    </section>
  );
}

/** Running text; a line break in it starts a new line (one thought per line). */
export function GuideText({
  title,
  text,
}: {
  title: string;
  text: string | null;
}) {
  if (!text) return null;
  return (
    <GuidePart title={title}>
      <p className={styles.prose}>{text}</p>
    </GuidePart>
  );
}

/** Short texts side by side on the page, one under the other in the dialog. */
export function GuideTexts({
  parts,
}: {
  parts: { title: string; text: string | null }[];
}) {
  const onPage = use(OnPage);
  const written = parts.filter(part => part.text);
  if (!onPage || written.length < 2)
    return written.map(part => <GuideText key={part.title} {...part} />);
  return (
    <div className={styles.columns}>
      {written.map(part => (
        <section key={part.title}>
          <h2 className={report.shout}>{part.title}</h2>
          <p className={styles.prose}>{part.text}</p>
        </section>
      ))}
    </div>
  );
}

/** Where the texts come from, in small under the parts. */
export function GuideSource({ children }: { children: ReactNode }) {
  return (
    <p
      className={cn(
        'text-xs leading-relaxed text-muted-foreground',
        use(OnPage) && styles.source
      )}
    >
      {children}
    </p>
  );
}
