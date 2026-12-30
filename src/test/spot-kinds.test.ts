import { describe, expect, it } from 'vitest';
import { spotKind } from '@/lib/spot-kinds';
import { SPECIES_DATA } from '@/data/species';

describe('the kind of a spot', () => {
  it('follows the species, nuts with the berries', () => {
    expect(spotKind({ id: 'boletus' })).toBe('mushroom');
    expect(spotKind({ id: 'nettle' })).toBe('plant');
    for (const { id, category } of SPECIES_DATA)
      if (category === 'berry' || category === 'nut')
        expect(spotKind({ id })).toBe('berry');
  });

  it('is unknown without a species of the list', () => {
    expect(spotKind(null)).toBe('unknown');
    expect(spotKind({ name: 'Boletus' })).toBe('unknown');
    expect(spotKind({ id: 'from-a-newer-version' })).toBe('unknown');
  });
});
