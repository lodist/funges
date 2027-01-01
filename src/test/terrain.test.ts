import { describe, expect, it } from 'vitest';
import {
  hasTerrain,
  heightTileUrl,
  isTooFarFor3D,
  SHADOWS,
} from '@/lib/terrain';

describe('where the map can be seen in 3D', () => {
  it('is every region, from close enough to see mountains rise', () => {
    expect(hasTerrain([8.9, 46.23], 10)).toBe(true); // Locarno
    expect(hasTerrain([8.9, 46.23], 4)).toBe(false); // all of Europe on screen
    expect(hasTerrain([12.95, 41.68], 10)).toBe(true); // Segni
    expect(hasTerrain([-121.76, 46.85], 9)).toBe(true); // Mount Rainier
    expect(hasTerrain([170.14, -43.6], 9)).toBe(true); // Aoraki / Mount Cook
    expect(hasTerrain([158.8, 53.3], 9)).toBe(true); // Kamchatka
    expect(hasTerrain([-70, -33], 9)).toBe(false); // the Andes, no forecast there
  });

  it('reads a tile from the file of the zoom 4 tile it lies in', () => {
    expect(heightTileUrl('heights://10/537/363')).toBe(
      'pmtiles://https://data.fung.es/basemap/heights_z10/8_5.pmtiles/10/537/363'
    );
    expect(heightTileUrl('heights://6/33/22')).toMatch(
      /\/8_5\.pmtiles\/6\/33\/22$/
    );
  });

  it('draws shadows only where the relief has no picture of them', () => {
    expect(SHADOWS.map(({ id, source }) => [id, source.bounds])).toEqual([
      ['hillshade_anz', [112, -48, 179, -10]],
      ['hillshade_ru', [45, 41, 180, 82]], // Europe's picture ends at 45 E
    ]);
  });

  it('ends further out, never where it has just begun', () => {
    expect(isTooFarFor3D(7)).toBe(false);
    expect(isTooFarFor3D(6.8)).toBe(true);
  });
});
