import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  ATLAS_RAMP,
  atlasTitle,
  blendMonths,
  curveAt,
  dayOfYear,
  inWindow,
  mapView,
  placeLabel,
  projection,
  seasonWindows,
} from '@/lib/season-atlas';

describe('the season atlas helpers', () => {
  it('blends a day between the month mids around it', () => {
    const [a, b, f] = blendMonths(300); // 27 October: between 15 Oct (288) and 15 Nov (319)
    expect([a, b]).toEqual([9, 10]);
    expect(f).toBeCloseTo(12 / 31);
  });

  it('wraps the blend around New Year', () => {
    const [a, b, f] = blendMonths(1);
    expect([a, b]).toEqual([11, 0]);
    expect(f).toBeCloseTo(17 / 31);
    expect(blendMonths(360).slice(0, 2)).toEqual([11, 0]);
  });

  it('reads a curve on a day', () => {
    const curve = Array(12).fill(0);
    curve[8] = 1;
    expect(curveAt(curve, 258)).toBe(1);
    expect(curveAt(curve, 273)).toBeCloseTo(0.5);
  });

  it('finds one season, two seasons and one across New Year', () => {
    const autumn = [0, 0, 0, 0, 0, 0, 0.3, 0.8, 1, 0.6, 0.5, 0.1];
    expect(seasonWindows(autumn)).toEqual([[7, 10]]);
    const twice = [0, 0, 0, 0, 0.9, 0.6, 0, 0, 0.7, 1, 0.5, 0];
    expect(seasonWindows(twice)).toEqual([
      [4, 5],
      [8, 10],
    ]);
    const winter = [1, 0.7, 0.2, 0, 0, 0, 0, 0, 0, 0, 0.3, 0.6];
    expect(seasonWindows(winter)).toEqual([[11, 1]]);
    expect(inWindow([11, 1], 0)).toBe(true);
    expect(inWindow([11, 1], 5)).toBe(false);
    expect(seasonWindows(Array(12).fill(1))).toEqual([[0, 11]]);
  });

  it('names each continent and a country in the reader’s language', () => {
    const say = (key: string) => `[${key}]`;
    const continent = (c: 'EU' | 'US' | 'ANZ') =>
      placeLabel(
        { kind: 'continent', iso: null, name: '', continent: c },
        'en',
        say
      );
    expect(continent('EU')).toBe('[europe]');
    expect(continent('US')).toBe('[unitedStates]');
    expect(continent('ANZ')).toBe('[regions.ANZ]');
    const nz = {
      kind: 'country',
      iso: 'NZ',
      name: 'New Zealand',
      continent: 'ANZ',
    } as const;
    expect(placeLabel(nz, 'de', say)).toBe('Neuseeland');
  });

  it('counts 29 February as the 28th', () => {
    expect(dayOfYear(new Date(2026, 0, 1))).toBe(1);
    expect(dayOfYear(new Date(2026, 11, 31))).toBe(365);
    expect(dayOfYear(new Date(2028, 2, 1))).toBe(60);
    expect(dayOfYear(new Date(2028, 11, 31))).toBe(365);
  });

  it('colours the legend and bars as the build colours the map', () => {
    // The map frames are baked by the site build; a ramp edited on one side only
    // would give the map and its legend different colours.
    const script = readFileSync('scripts/build_season_atlas_site.py', 'utf8');
    const baked = script.match(/^RAMP = \[([^\]]*)\]/m)?.[1] ?? '';
    expect([...baked.matchAll(/"(#[0-9a-f]{6})"/g)].map(m => m[1])).toEqual(
      ATLAS_RAMP
    );
  });

  it('keeps a place in shape and within the height it is given', () => {
    const p = projection([0, 40, 10, 50], 1000, 2000);
    expect(p.width).toBe(1000);
    expect(p.height).toBeCloseTo(1000 / Math.cos((45 * Math.PI) / 180), 6);
    const tall = projection([0, 40, 10, 50], 1000, 500);
    expect(tall.height).toBeCloseTo(500);
    expect(tall.x(10)).toBeCloseTo(tall.width);
    expect(tall.y(40)).toBeCloseTo(500);
  });

  it('opens the forecast map on a place, whatever the map showed last', () => {
    // Switzerland on a 1280 × 800 screen.
    const view = mapView([5.96, 45.82, 10.49, 47.81], 1280, 800);
    expect(view.lng).toBeCloseTo(8.225, 3);
    // The Mercator middle sits a little north of the plain average (46.815).
    expect(view.lat).toBeGreaterThan(46.815);
    expect(view.lat).toBeLessThan(46.85);
    // The height binds: 2° of latitude fill ~85% of 800 px.
    expect(view.zoom).toBeCloseTo(7.36, 1);
    expect(mapView([5.96, 45.82, 10.49, 47.81], 640, 400).zoom).toBeCloseTo(
      view.zoom - 1,
      1
    );
  });
});

describe("an atlas page's title", () => {
  const say = (key: string, options?: Record<string, unknown>) =>
    `${key} ${JSON.stringify(options)}`;
  const curve = (months: Record<number, number>) =>
    Array.from({ length: 12 }, (_, month) => months[month] ?? 0);

  it('names a one-month season once', () => {
    expect(
      atlasTitle('Morel season in Arizona', curve({ 3: 1 }), 'en', say)
    ).toBe('Morel season in Arizona (Apr)');
  });

  it('gives a longer one its months and its peak', () => {
    const title = atlasTitle('Morels', curve({ 3: 0.8, 4: 1 }), 'en', say);
    expect(title).toContain('"months":"Apr–May"');
    expect(title).toContain('"month":"May"');
  });
});

describe('the season phrases', () => {
  // "Saison du cèpe de Bordeaux en Norvège": written out for every mushroom
  // and place, so no language falls back on "Cèpe de Bordeaux : Norvège".
  const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'pt', 'pl', 'ru'];
  const texts = (language: string) =>
    JSON.parse(
      readFileSync(`src/i18n/locales/${language}/reports.json`, 'utf8')
    ) as Record<'seasonOf' | 'inPlace' | 'recognise', Record<string, string>>;
  const english = texts('en');

  it.each(LANGUAGES)('says every one in %s, without a colon', language => {
    const own = texts(language);
    for (const part of ['seasonOf', 'inPlace', 'recognise'] as const) {
      expect(Object.keys(own[part])).toEqual(Object.keys(english[part]));
      for (const text of Object.values(own[part]))
        expect(text).toMatch(/^[^:{}]+$/);
    }
    expect(Object.keys(own.recognise)).toEqual(Object.keys(own.seasonOf));
  });

  it('reads as a sentence would say it', () => {
    const heading = (language: string, species: string, place: string) => {
      const { seasonOf, inPlace } = texts(language);
      return `${seasonOf[species]} ${inPlace[place]}`;
    };
    expect(heading('en', 'mushroom', 'netherlands')).toBe(
      'Porcini season in the Netherlands'
    );
    expect(heading('fr', 'mushroom', 'norway')).toBe(
      'Saison du cèpe de Bordeaux en Norvège'
    );
    expect(heading('ru', 'chant', 'france')).toBe(
      'Сезон лисички обыкновенной во Франции'
    );
  });
});
