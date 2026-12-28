import { expect, it } from 'vitest';
import { seasonSentences } from '@/lib/season-atlas';
import { unitIn } from '@/lib/units';

it('writes units in the reader’s script', () => {
  expect(unitIn(' mm', 'ru')).toBe(' мм');
  expect(unitIn(' m/s', 'ru-RU')).toBe(' м/с');
  expect(unitIn(' °C', 'ru')).toBe(' °C');
  expect(unitIn(' mm', 'de')).toBe(' mm');
});

it('ends a season on one full stop after a short month', () => {
  const curve = [0, 0, 0, 0, 0, 0, 1, 1, 0.8, 0, 0, 0];
  const say = (key: string, vars?: Record<string, string>) =>
    `${key} ${Object.values(vars ?? {}).join()}.`;
  for (const line of seasonSentences(curve, 'ru', say))
    expect(line).not.toContain('..');
});
