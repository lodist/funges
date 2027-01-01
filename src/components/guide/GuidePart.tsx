import type { ReactNode } from 'react';
import report from '@/components/data/Report.module.scss';
import { cn } from '@/lib/utils';
import styles from './Guide.module.scss';

/** A part of a species' or crop's page, its heading beside it as in the data
 *  reports. */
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
  return (
    <section className={cn(report.section, warning && styles.warning)}>
      <div className={report.intro}>
        <h2>{title}</h2>
      </div>
      <div className={cn(report.body, 'flex flex-col gap-4')}>{children}</div>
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

/** Short texts side by side. */
export function GuideTexts({
  parts,
}: {
  parts: { title: string; text: string | null }[];
}) {
  const written = parts.filter(part => part.text);
  if (written.length < 2)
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
        styles.source
      )}
    >
      {children}
    </p>
  );
}
