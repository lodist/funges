import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * i18next leaves a placeholder it gets no value for as it is, on screen. My
 * garden's shade warning read "needs {{hours}} hours of sun" because the call
 * passed `count`, and neither the types nor the locale checks look at both the
 * text and the call. This does, for the calls that name their key and their
 * values outright; the other languages carry English's placeholders.
 */
const DIR = 'src/i18n/locales/en';
const namespaces: Record<string, unknown> = Object.fromEntries(
  readdirSync(DIR).map(file => [
    file.slice(0, -'.json'.length),
    JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')),
  ])
);

/** The texts a key can give: its own and its plural forms. */
function texts(ns: string, key: string): string[] {
  const path = key.split('.');
  const last = path.pop()!;
  const at = path.reduce<unknown>(
    (o, k) => (o as Record<string, unknown> | undefined)?.[k],
    namespaces[ns]
  ) as Record<string, unknown> | undefined;
  return ['', '_one', '_other']
    .map(end => at?.[last + end])
    .filter(text => typeof text === 'string');
}

const wanted = (text: string) =>
  [...text.matchAll(/\{\{\s*(\w+)/g)].map(m => m[1]);

/** What stands between `open` and its closing bracket. */
function inside(code: string, open: number): string {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if ('({['.includes(code[i])) depth++;
    if (')}]'.includes(code[i]) && --depth === 0)
      return code.slice(open + 1, i);
  }
  return '';
}

/** The names an object literal gives values to; null when it spreads one. */
function named(object: string): string[] | null {
  let flat = object.replace(/'[^'\n]*'|`[^`]*`/g, '_');
  for (let last = ''; last !== flat;) {
    last = flat;
    flat = flat.replace(
      /\([^()[\]{}]*\)|\[[^()[\]{}]*\]|\{[^()[\]{}]*\}/g,
      '_'
    );
  }
  if (flat.includes('...')) return null;
  return flat
    .replace(/\/\/.*$/gm, '')
    .split(',')
    .map(part => part.split(':')[0].trim())
    .filter(Boolean);
}

/** `t('key', { … })` calls that leave out a value their text shows. */
function unfilled(code: string): { seen: number; missing: string[] } {
  const own = /useTranslation\(\s*\[?\s*'([\w-]+)'/.exec(code)?.[1];
  const missing: string[] = [];
  let seen = 0;
  for (const call of code.matchAll(/\bt\(\s*'([^'\n]+)'\s*(,\s*\{|,?\s*\))/g)) {
    const [ns, key] = call[1].includes(':')
      ? call[1].split(':')
      : [own ?? 'translation', call[1]];
    const found = texts(ns, key);
    if (!found.length) continue;
    const given = call[2].endsWith('{')
      ? named(inside(code, call.index + call[0].length - 1))
      : [];
    if (!given) continue;
    seen++;
    for (const name of new Set(found.flatMap(wanted)))
      if (!given.includes(name)) missing.push(`${key}: {{${name}}}`);
  }
  return { seen, missing };
}

describe('the values a text shows', () => {
  it('finds a value left out', () => {
    const call = (values: string) =>
      unfilled(
        `useTranslation('huerta'); t('planner.sun.short', { ${values} })`
      ).missing;
    expect(call('crop: name(a, { b }), count: 3')).toEqual([
      'planner.sun.short: {{hours}}',
    ]);
    expect(call('crop, hours: crop.sun')).toEqual([]);
  });

  it('every call gives its text what it shows', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .map(p => p.replace(/\\/g, '/'))
      .filter(
        p => /\.tsx?$/.test(p) && !/\.stories\.|^test\/|\.test\./.test(p)
      );
    let seen = 0;
    const missing = files.flatMap(p => {
      const found = unfilled(readFileSync(`src/${p}`, 'utf8'));
      seen += found.seen;
      return found.missing.map(x => `${p} ${x}`);
    });
    expect(seen).toBeGreaterThan(500);
    expect(missing).toEqual([]);
  });
});
