import { describe, expect, it } from 'vitest';
import {
  daysSinceSoaking,
  describeConditions,
  topSpecies,
} from '@/lib/conditions';
import type { ForagingRow } from '@/lib/data';

const START = Date.UTC(2026, 9, 1);
/** Days of weather, oldest first; `rain` is mm per day. */
const days = (rain: number[], rest: Partial<ForagingRow> = {}) =>
  rain.map(
    (precip_mm, i) =>
      ({
        date: new Date(START + i * 864e5).toISOString().slice(0, 10),
        zone: '_all',
        precip_mm,
        temp_avg: 12,
        humidity: 80,
        ...rest,
      }) as ForagingRow
  );
const describe14 = (history: ForagingRow[], forecast: ForagingRow[] = []) =>
  describeConditions({
    history,
    forecast,
    days: 14,
    location: 'Testland',
    language: 'en',
    top: [],
    scores: [],
    say: (key, vars) => (vars ? `${key}${JSON.stringify(vars)}` : key),
  });
const dry = (n: number) => Array<number>(n).fill(0);

describe('the verdict', () => {
  it.each([
    ['freezing', days(dry(14), { temp_avg: 1 })],
    ['tooWarm', days(dry(14), { temp_avg: 28 })],
    ['flush', days([...dry(3), 9, 9, 9, 9, ...dry(7)])],
    ['aligned', days(Array<number>(14).fill(3))],
    ['rainScarce', days(dry(14))],
    ['tooCool', days(Array<number>(14).fill(3), { temp_avg: 4 })],
    ['tooHot', days(Array<number>(14).fill(3), { temp_avg: 23 })],
    ['dryAir', days(Array<number>(14).fill(3), { humidity: 50 })],
    ['slow', days(Array<number>(14).fill(1))],
  ])('says %s', (verdict, history) => {
    expect(describe14(history)?.verdict).toBe(verdict);
  });

  it('reads the last two weeks, whatever window the page shows', () => {
    const wetThenDry = days([...Array<number>(20).fill(9), ...dry(14)]);
    const shown = describeConditions({
      history: wetThenDry,
      forecast: [],
      days: 30,
      location: 'Testland',
      language: 'en',
      top: [],
      scores: [],
      say: key => key,
    });
    expect(shown?.verdict).toBe('rainScarce');
    expect(shown?.rain).toBe(16 * 9);
  });

  it('has nothing to say without data', () => {
    expect(describe14([])).toBeNull();
  });
});

describe('days since a soaking rain', () => {
  it('counts back from today', () => {
    expect(daysSinceSoaking(days([0, 9, 2, 2]))).toBe(2);
    expect(daysSinceSoaking(days([0, 0, 8]))).toBe(0);
    expect(daysSinceSoaking(days([1, 2, 3]))).toBeNull();
  });

  it('takes a tenth of the area for enough, where the spread is known', () => {
    const [far, near] = days([2, 2]);
    expect(daysSinceSoaking([{ ...far, precip_p90: 12 }, near])).toBe(1);
  });
});

describe('the best species', () => {
  it('leaves group layers and zeros out, the best first', () => {
    const [row] = days([0]);
    const scored = { ...row, scores: { a: 3, b: 7, group: 9, none: 0 } };
    const known = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'group', name: 'Group', compositeOf: ['a', 'b'] },
    ];
    expect(topSpecies(scored, known, 5).map(s => s.name)).toEqual(['B', 'A']);
    expect(topSpecies(scored, known, 1)).toHaveLength(1);
    expect(topSpecies(undefined, known, 5)).toEqual([]);
  });
});
