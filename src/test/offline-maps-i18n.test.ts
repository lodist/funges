import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DIR = 'src/i18n/locales';
const read = (lang: string, file: string) =>
  JSON.parse(readFileSync(`${DIR}/${lang}/${file}.json`, 'utf8'));

/**
 * The menu, the settings and the hint on the species picker all send people to
 * the offline maps page, so they have to call it what the page calls itself.
 */
describe('the offline maps page has one name', () => {
  it.each(readdirSync(DIR))('in %s', lang => {
    const { title } = read(lang, 'offline');
    expect(read(lang, 'sidebar').offlineMaps).toBe(title);
    expect(read(lang, 'settings').offlineMaps).toBe(title);
    expect(read(lang, 'map').species.notAvailableOffline).toContain(title);
  });
});
