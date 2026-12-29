import type { CSSProperties } from 'react';

/** A letter's width in ems is about the same in every Latin word; the heading
 *  font has no Cyrillic, and the one standing in for it is wider. */
const width = (word: string) =>
  [...word].reduce(
    (sum, c) => sum + (/\p{Script=Cyrillic}/u.test(c) ? 1.35 : 1),
    0
  );

/** How long a heading's longest word is, for Report.module.scss to size the
 *  heading by: "szlachetnego" has to fit a phone's line whole. Browsers
 *  hyphenate only some languages, and break the others' words anywhere. */
export const fitHeading = (text: string) =>
  ({
    '--longest': Math.max(...text.split(/\s|(?<=-)/).map(width)),
  }) as CSSProperties;
