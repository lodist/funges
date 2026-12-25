import type { CSSProperties } from 'react';
import styles from './Report.module.scss';

/** The report's one number, counting up to itself. */
export function CountUp({ value }: { value: number }) {
  return (
    <>
      <span
        // A new number counts from the start.
        key={value}
        className={styles.count}
        aria-hidden='true'
        style={
          {
            '--n': value,
            minWidth: `${String(value).length}ch`,
          } as CSSProperties
        }
      />
      <span className='sr-only'>{value}</span>
    </>
  );
}
