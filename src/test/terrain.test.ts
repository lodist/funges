import { describe, expect, it } from 'vitest';
import { hasTerrain } from '@/lib/terrain';

describe('where the map can be seen in 3D', () => {
  it('is the Alps, from close enough to see them rise', () => {
    expect(hasTerrain([8.9, 46.23], 10)).toBe(true); // Locarno
    expect(hasTerrain([8.9, 46.23], 4)).toBe(false); // all of Europe on screen
    expect(hasTerrain([12.95, 41.68], 10)).toBe(false); // Segni
    expect(hasTerrain([5.9, 52.2], 10)).toBe(false); // Apeldoorn
  });
});
