import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BLOOM_CODE,
  BLOOM_IDLE,
  BLOOM_RAMP,
  BLUEBELL,
  FOLIAGE,
  HEATHER,
  MIMOSA,
  SUPERBLOOM,
  WATTLE,
  bloomFillColor,
  bloomFillOpacity,
  bloomGradientCss,
  bloomInSeason,
  bloomLayerId,
  bloomStatus,
  bloomTilesUrl,
  bloomWhen,
  formatBloomDate,
  isBloomLayer,
  seasonalSpectacle,
  spectacleOfLayer,
  spectaclesInSeason,
  unixDay,
} from '@/lib/bloom';
import { isMapSpecies } from '@/data/species';
import { layerRegion } from '@/store/mapStore';
import type { TFunction } from 'i18next';

describe('bloom days', () => {
  it('counts local calendar days since 1970-01-01', () => {
    expect(unixDay(new Date(1970, 0, 1, 23, 30))).toBe(0);
    expect(unixDay(new Date(1970, 0, 2))).toBe(1);
    // What backend/bloom.py writes for 6 April 2027: (date - 1970-01-01).days
    expect(unixDay(new Date(2027, 3, 6))).toBe(20914);
  });

  it('formats a peak day as a date in the given language', () => {
    expect(formatBloomDate(20914, 'en')).toBe('April 6');
    expect(formatBloomDate(20914, 'de')).toBe('6. April');
    expect(formatBloomDate(20914, 'en', 'short')).toBe('Apr 6');
  });

  it('is in season from February to June, when the backend builds it', () => {
    expect(bloomInSeason(new Date(2027, 0, 31))).toBe(false);
    expect(bloomInSeason(new Date(2027, 1, 1))).toBe(true);
    expect(bloomInSeason(new Date(2027, 5, 30))).toBe(true);
    expect(bloomInSeason(new Date(2027, 6, 1))).toBe(false);
  });

  it('runs on the southern year in Australia and New Zealand: August to December', () => {
    const september = new Date(2026, 8, 15);
    expect(bloomInSeason(september, undefined, 'anz')).toBe(true);
    expect(bloomInSeason(september, undefined, 'ne')).toBe(false);
    expect(bloomInSeason(new Date(2027, 2, 1), undefined, 'anz')).toBe(false);
    expect(spectaclesInSeason(september, ['anz']).map(s => s.code)).toContain(
      BLOOM_CODE
    );
    expect(
      spectaclesInSeason(september, ['ne', 'se']).map(s => s.code)
    ).not.toContain(BLOOM_CODE);
    expect(bloomTilesUrl('anz')).toBe(
      'pmtiles://https://data.fung.es/ANZ/anz_bloom.pmtiles'
    );
  });
});

describe('bloomStatus', () => {
  const peak = 100;
  it.each([
    [70, 'later'],
    [79, 'soon'],
    [97, 'soon'],
    [98, 'peak'],
    [102, 'peak'],
    [103, 'past'],
    [114, 'past'],
    [115, 'past'],
    [250, 'past'],
    [251, 'stale'],
  ])('on day %i is %s', (day, status) => {
    expect(bloomStatus(peak, day)).toBe(status);
  });

  it('treats a cell without a peak as stale, so a click lists nothing', () => {
    expect(bloomStatus(Number(undefined), 100)).toBe('stale');
  });
});

describe('bloomFillColor', () => {
  it('colours by days to peak on the given day', () => {
    const expression = bloomFillColor(20900) as unknown[];
    expect(expression.slice(0, 3)).toEqual([
      'interpolate',
      ['linear'],
      ['-', ['get', 'peak'], 20900],
    ]);
    expect(expression.slice(3)).toEqual(BLOOM_RAMP.flat());
  });

  it('keeps a finished town a steady pale green, never transparent', () => {
    const done = BLOOM_RAMP.filter(
      ([toPeak]) => toPeak >= -150 && toPeak <= -14
    );
    expect(done.length).toBe(2);
    expect(done[0][1]).toBe(done[1][1]);
    expect(done[0][1]).not.toMatch(/, 0\)$/);
  });

  it('is transparent only for last season, peaks over 150 days old', () => {
    expect(BLOOM_RAMP[0]).toEqual([-151, 'rgba(156, 196, 148, 0)']);
  });

  it('draws the legend from later to past: yellow, pink, then green', () => {
    const css = bloomGradientCss();
    expect(css.startsWith(`linear-gradient(to right, ${BLOOM_IDLE} 0%`)).toBe(
      true
    );
    expect(css).toContain('#c2185b');
    // It ends on the steady "done" green, not on the months of it after.
    expect(css.endsWith('rgba(156, 196, 148, 0.45) 100%)')).toBe(true);
  });

  it('puts the deep pink in the middle of the legend, under its label', () => {
    const at = [...bloomGradientCss().matchAll(/#c2185b ([\d.]+)%/g)].map(m =>
      Number(m[1])
    );
    expect(at.length).toBe(2);
    expect(Math.min(...at)).toBeGreaterThan(40);
    expect(Math.max(...at)).toBeLessThan(60);
  });

  it('never paints the days after the peak pink', () => {
    const past = BLOOM_RAMP.filter(([toPeak]) => toPeak < -2);
    expect(past.length).toBeGreaterThan(0);
    for (const [, colour] of past) {
      expect(colour).not.toMatch(/#c2185b|216, 27, 96/);
    }
  });
});

describe('bloomWhen', () => {
  const t = ((key: string, options?: { count?: number }) =>
    options?.count === undefined
      ? key
      : `${key}:${options.count}`) as unknown as TFunction;

  it('says how far the peak is', () => {
    expect(bloomWhen(t, 110, 100)).toBe('bloom.inDays:10');
    expect(bloomWhen(t, 101, 100)).toBe('bloom.atPeak');
    expect(bloomWhen(t, 95, 100)).toBe('bloom.daysAgo:5');
  });
});

describe('the bloom layer on the map', () => {
  it('is a valid map code without a catalog entry', () => {
    expect(isMapSpecies(BLOOM_CODE)).toBe(true);
  });

  it('names its layers like a species fill, so region matching applies', () => {
    expect(bloomLayerId('usw')).toBe('cherry_blossom_usw');
    expect(layerRegion(bloomLayerId('usw'))).toBe('usw');
    expect(isBloomLayer('cherry_blossom_ne')).toBe(true);
    expect(isBloomLayer('mushroom_ne')).toBe(false);
    expect(bloomTilesUrl('se')).toBe(
      'pmtiles://https://data.fung.es/EU/SE/se_bloom.pmtiles'
    );
  });
});

describe('bluebell and superbloom', () => {
  it('are map codes whose layers and tiles follow the cherry pattern', () => {
    expect(isMapSpecies('bluebell') && isMapSpecies('superbloom')).toBe(true);
    expect(spectacleOfLayer(bloomLayerId('se', BLUEBELL))).toBe(BLUEBELL);
    expect(spectacleOfLayer('superbloom_usw')).toBe(SUPERBLOOM);
    expect(bloomTilesUrl('usw', SUPERBLOOM)).toBe(
      'pmtiles://https://data.fung.es/USA/USW/usw_superbloom.pmtiles'
    );
  });

  it('are in season when the backend builds them', () => {
    expect(bloomInSeason(new Date(2027, 2, 1), BLUEBELL)).toBe(true);
    expect(bloomInSeason(new Date(2027, 1, 28), BLUEBELL)).toBe(false);
    expect(bloomInSeason(new Date(2027, 0, 1), SUPERBLOOM)).toBe(true);
    expect(bloomInSeason(new Date(2027, 5, 1), SUPERBLOOM)).toBe(false);
    expect(bloomInSeason(new Date(2027, 6, 1), HEATHER)).toBe(true);
    expect(bloomInSeason(new Date(2027, 9, 1), HEATHER)).toBe(false);
    expect(spectacleOfLayer('heather_ne')).toBe(HEATHER);
    expect(bloomInSeason(new Date(2026, 8, 1), FOLIAGE)).toBe(true);
    expect(bloomInSeason(new Date(2026, 11, 1), FOLIAGE, 'use')).toBe(true);
    expect(bloomInSeason(new Date(2026, 11, 1), FOLIAGE, 'se')).toBe(true);
    expect(bloomInSeason(new Date(2027, 0, 1), FOLIAGE, 'se')).toBe(false);
    // Half a year on in Australia and New Zealand: March to June.
    expect(bloomInSeason(new Date(2027, 2, 1), FOLIAGE, 'anz')).toBe(true);
    expect(bloomInSeason(new Date(2027, 5, 30), FOLIAGE, 'anz')).toBe(true);
    expect(bloomInSeason(new Date(2027, 6, 1), FOLIAGE, 'anz')).toBe(false);
    expect(bloomInSeason(new Date(2026, 9, 1), FOLIAGE, 'anz')).toBe(false);
    expect(spectacleOfLayer('foliage_usw')).toBe(FOLIAGE);
    expect(bloomTilesUrl('ne', FOLIAGE)).toBe(
      'pmtiles://https://data.fung.es/EU/NE/ne_foliage.pmtiles'
    );
  });

  it('draws a superbloom cell without a bloom in sand, fainter the weaker it is', () => {
    const [op, dry, sand] = bloomFillColor(100, SUPERBLOOM) as unknown[];
    expect(op).toBe('case');
    expect(dry).toEqual(['<', ['get', 'level'], 0.5]);
    expect(sand).toBe(SUPERBLOOM.levels?.noneColor);
    expect(bloomFillOpacity(SUPERBLOOM, 'usw')).toEqual([
      'interpolate',
      ['linear'],
      ['get', 'level'],
      0,
      0.6,
      1,
      0.45,
      2,
      0.7,
      3,
      0.9,
    ]);
    // Without levels the plain ramp.
    expect((bloomFillColor(100, BLUEBELL) as unknown[])[0]).toBe('interpolate');
  });
});

describe('bloomFillOpacity', () => {
  it("is the forecast's where a spectacle shares its land, less where it runs out", () => {
    const [, , , , far] = bloomFillOpacity(FOLIAGE, 'se') as unknown[];
    expect(far).toEqual(['*', 0.8, ['coalesce', ['get', 'strength'], 1]]);
  });

  it('is full on a ground of its own, and where the land is still fragments', () => {
    const style = JSON.parse(
      readFileSync('public/funges_style.json', 'utf8')
    ) as { layers: { id: string; paint: Record<string, unknown> }[] };
    const full = style.layers.find(layer => layer.id === 'mushroom_ne')!.paint[
      'fill-opacity'
    ];
    expect(bloomFillOpacity(BLUEBELL, 'ne')).toEqual(full);
    expect(bloomFillOpacity(FOLIAGE, 'usw')).toEqual(full);
  });
});

describe('spectaclesInSeason: the Species page tiles', () => {
  const on = (
    month: number,
    regions: readonly ('ne' | 'se' | 'use' | 'usw' | 'anz')[]
  ) => spectaclesInSeason(new Date(2026, month, 15), regions).map(s => s.code);

  it('lists what is on now in the region', () => {
    expect(on(9, ['ne'])).toEqual(['foliage']);
    expect(on(11, ['use'])).toEqual(['foliage']);
    expect(on(3, ['ne'])).toEqual([BLOOM_CODE, 'bluebell', 'mimosa']);
    expect(on(3, ['usw'])).toEqual([BLOOM_CODE, 'superbloom', 'mimosa']);
    expect(on(7, ['anz'])).toEqual([BLOOM_CODE, 'wattle']);
    expect(on(4, ['anz'])).toEqual(['foliage']);
  });

  it('nothing between seasons, nothing the region does not have', () => {
    expect(on(10, ['ne', 'se', 'use', 'usw'])).toEqual(['foliage']);
    expect(on(7, ['use', 'usw'])).toEqual([]);
    expect(on(1, ['anz'])).toEqual([]);
  });
});

describe('seasonalSpectacle: what the landing points at', () => {
  const europe = ['ne', 'se'] as const;
  const america = ['use', 'usw'] as const;
  const anz = ['anz'] as const;
  const on = (
    month: number,
    regions: readonly ('ne' | 'se' | 'use' | 'usw' | 'anz')[]
  ) => seasonalSpectacle(new Date(2026, month, 15), regions);

  it('picks the spectacle in season', () => {
    expect(on(9, europe)).toEqual({ spectacle: FOLIAGE, inSeason: true });
    expect(on(7, europe).spectacle).toBe(HEATHER);
    expect(on(2, america)).toEqual({ spectacle: SUPERBLOOM, inSeason: true });
    // Mimosa's months run over New Year: December to April.
    expect(on(11, europe)).toEqual({ spectacle: MIMOSA, inSeason: true });
    expect(on(0, america)).toEqual({ spectacle: MIMOSA, inSeason: true });
    expect(on(6, anz)).toEqual({ spectacle: WATTLE, inSeason: true });
    expect(on(4, anz)).toEqual({ spectacle: FOLIAGE, inSeason: true });
  });

  it('of two in season, the one nearer its peak', () => {
    expect(on(2, europe).spectacle.code).toBe(BLOOM_CODE);
    expect(on(4, europe).spectacle).toBe(BLUEBELL);
    // Heather is fading as foliage starts: a tie goes to the later start.
    expect(on(8, europe).spectacle).toBe(FOLIAGE);
    // In June the southern foliage is falling as the wattle starts.
    expect(on(5, anz).spectacle).toBe(WATTLE);
  });

  it('with none in season, the next to start', () => {
    expect(on(6, america)).toEqual({ spectacle: FOLIAGE, inSeason: false });
    expect(on(0, anz)).toEqual({ spectacle: FOLIAGE, inSeason: false });
  });

  it('runs cherry blossom on the southern year in Australia and New Zealand', () => {
    expect(on(9, anz).spectacle.code).toBe(BLOOM_CODE);
    expect(on(11, anz).spectacle.code).toBe(BLOOM_CODE);
  });

  it('never points at a spectacle the continent does not have', () => {
    for (let month = 0; month < 12; month++) {
      expect([SUPERBLOOM, WATTLE]).not.toContain(on(month, europe).spectacle);
      expect([BLUEBELL, HEATHER, WATTLE]).not.toContain(
        on(month, america).spectacle
      );
      expect([BLUEBELL, HEATHER, SUPERBLOOM, MIMOSA]).not.toContain(
        on(month, anz).spectacle
      );
    }
  });
});
