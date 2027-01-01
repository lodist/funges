import type { CSSProperties } from 'react';
import { Link } from '@tanstack/react-router';
import report from '@/components/data/Report.module.scss';
import { ArrowRight, ChevronDown } from '@/lib/icons';
import { cn } from '@/lib/utils';
import styles from './Guide.module.scss';
import type { GuideEntry, GuideGroup } from './GuideScene';

/** Where to go from here: photographs of what is close to it, two blocks that
 *  lead on, and every page of its kind folded away under them. */
export function GuideFoot({
  title,
  tiles,
  blocks,
  indexTitle,
  groups,
  current,
}: {
  title: string;
  tiles: (GuideEntry & { photo: string | null })[];
  blocks: { to: string; title: string; text: string }[];
  indexTitle: string;
  groups: GuideGroup[];
  current: string;
}) {
  return (
    <>
      {tiles.length > 0 ? (
        <section>
          <h2 className={cn(report.shout, styles.tilesHead, 'text-3xl')}>
            {title}
          </h2>
          <ul
            className={styles.tiles}
            style={
              {
                '--all': tiles.length,
                // Two rows of three, or all in one: never a hole.
                '--mid': tiles.length === 6 ? 3 : tiles.length,
              } as CSSProperties
            }
          >
            {tiles.map(tile => (
              <li key={tile.id}>
                <Link to={tile.href} className={cn(styles.tile, 'focus-ring')}>
                  {tile.photo ? (
                    <img
                      src={tile.photo}
                      alt=''
                      loading='lazy'
                      decoding='async'
                    />
                  ) : null}
                  <span>{tile.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className={report.more}>
        {blocks.map((block, i) => (
          <Link
            key={block.to}
            to={block.to}
            className={cn(i ? report.sandy : report.green, 'focus-ring')}
          >
            <strong>
              {block.title}
              <ArrowRight aria-hidden='true' />
            </strong>
            <span>{block.text}</span>
          </Link>
        ))}
      </div>
      <nav aria-label={indexTitle}>
        <details className={styles.index}>
          <summary className='focus-ring'>
            {indexTitle}
            <ChevronDown aria-hidden='true' />
          </summary>
          <div className={styles.groups}>
            {groups.map(group => (
              <section key={group.label}>
                <h3>{group.label}</h3>
                <ul>
                  {group.entries.map(entry => (
                    <li key={entry.id}>
                      <Link
                        to={entry.href}
                        aria-current={entry.id === current ? 'page' : undefined}
                        className='focus-ring'
                      >
                        {entry.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </details>
      </nav>
    </>
  );
}
