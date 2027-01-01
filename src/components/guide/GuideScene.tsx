import type { ReactNode } from 'react';
import { Link, useRouter } from '@tanstack/react-router';
import { fitHeading } from '@/components/data/fit-heading';
import report from '@/components/data/Report.module.scss';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ArrowLeft, ArrowRight } from '@/lib/icons';
import { cn } from '@/lib/utils';
import styles from './Guide.module.scss';

export interface GuideEntry {
  id: string;
  name: string;
  /** Its own page, in the page's language. */
  href: string;
}
/** The pages of one kind: mushrooms, herbs. */
export interface GuideGroup {
  label: string;
  entries: GuideEntry[];
}

/** The space's list, and the way through its pages: the one before, a picker
 *  that leads to any of them, the one after. */
export function GuideTop({
  title,
  to,
  entries,
  groups,
  current,
  pickLabel,
}: {
  title: string;
  to: string;
  /** In the order they are turned through. */
  entries: GuideEntry[];
  groups: GuideGroup[];
  current: string;
  pickLabel: string;
}) {
  const router = useRouter();
  const at = entries.findIndex(entry => entry.id === current);
  const before = entries[(at - 1 + entries.length) % entries.length];
  const after = entries[(at + 1) % entries.length];
  return (
    <div className={styles.top}>
      <Link to={to} className={cn(styles.home, 'focus-ring')}>
        {title}
      </Link>
      <div className={styles.turn}>
        <Link
          to={before.href}
          rel='prev'
          aria-label={before.name}
          title={before.name}
          className='focus-ring'
        >
          <ArrowLeft />
        </Link>
        <Select
          value={current}
          onValueChange={id => {
            const entry = entries.find(e => e.id === id);
            if (entry) void router.navigate({ to: entry.href });
          }}
        >
          <SelectTrigger aria-label={pickLabel} className='min-w-0'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {groups.map(group => (
              <SelectGroup key={group.label}>
                <SelectLabel>{group.label}</SelectLabel>
                {group.entries.map(entry => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        <Link
          to={after.href}
          rel='next'
          aria-label={after.name}
          title={after.name}
          className='focus-ring'
        >
          <ArrowRight />
        </Link>
      </div>
    </div>
  );
}

/** What the page opens with: the name shouted beside its photograph, and what
 *  the page puts under it. */
export function GuideScene({
  name,
  latin,
  photo,
  children,
  foot,
}: {
  name: string;
  latin: string;
  photo: string | null;
  children: ReactNode;
  /** Across the scene's whole width, under the words and the photograph. */
  foot?: ReactNode;
}) {
  return (
    <header className={cn(report.scene, styles.scene)}>
      <div className={styles.words}>
        <div>
          <h1 style={fitHeading(name)}>{name}</h1>
          <p className={styles.latin}>{latin}</p>
        </div>
        {children}
      </div>
      <figure className={styles.plate}>
        {photo ? <img src={photo} alt={`${name} (${latin})`} /> : null}
      </figure>
      {foot ? <div className={styles.foot}>{foot}</div> : null}
    </header>
  );
}
