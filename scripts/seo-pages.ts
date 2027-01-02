/**
 * The HTML of every page the site serves, written at build time: each species
 * and crop page and the space front pages in each indexed language, the app's
 * own pages (src/lib/seo-pages.ts) and the season atlas. A page is the built
 * index.html with its own title, description, canonical, share tags and
 * structured data, and for the indexed pages their text as plain HTML inside
 * #root, which the app replaces when it starts. GitHub Pages serves a folder's
 * index.html with a 200 (anything else gets 404.html). Also writes sitemap.xml.
 *
 * Reads the same files the app reads (translations, the species catalog, the
 * crop table), so imports are relative: vite.config.ts loads this file.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { GENERATED_SPECIES_DATA } from '../src/generated/species-catalog';
import { CROPS } from '../src/lib/huerta';
import { GUIDES } from '../src/lib/crop-guides';
import { heroPhoto } from '../src/lib/hero-photos';
import { lookalikesOf, speciesHead } from '../src/lib/lookalikes';
import {
  type AtlasCurve,
  type AtlasIndex,
  type AtlasPlace,
  type AtlasPlaceSummary,
  RARE_RECORDS,
  type Say,
  atlasDescription,
  atlasTitle,
  bestPlaces,
  curveMonths,
  placeLabel,
  recordsSentence,
  seasonSentences,
} from '../src/lib/season-atlas';
import {
  APP_PAGES,
  INDEXED_LANGUAGES,
  alternates,
  cropPageDescription,
  localPlaces,
  localizedPath,
  pageLanguages,
  pageTitle,
  seasonAlternates,
  seasonLanguages,
  seasonPage,
  type IndexedLanguage,
} from '../src/lib/seo-pages';

export interface Page {
  /** Ends in a slash: /de/arten/steinpilz/ */
  path: string;
  lang: IndexedLanguage;
  title: string;
  description: string;
  /** The text, as escaped plain HTML, in a <main data-static> the app
   *  replaces when it starts. */
  body: string;
  /** Written in each indexed language: hreflang links, in the sitemap too. */
  hreflang?: boolean;
  /** The page's languages when they are not all of them (a country's season
   *  pages): its hreflang links, given the site's origin. */
  alternates?: (origin: string) => { hreflang: string; href: string }[];
  /** Kept out of search engines and the sitemap. */
  noindex?: boolean;
  /** The picture a shared link shows, a path on the site; the share card
   *  when the page has none of its own. */
  image?: string;
  /** The picture the page opens with, fetched before the app asks for it. */
  preload?: string;
  /** schema.org data for search engines, given the site's origin. */
  jsonLd?: (origin: string) => object;
}

/** A species' photo by its id: the built file's path (scripts/seo-pages.ts
 *  learns them from the bundle). */
export type Photos = ReadonlyMap<string, string>;

/** What a shared link shows for a page without a picture: the logo on the
 *  app's sand, 1200×630. */
const SHARE_CARD = '/share.jpg';
const OG_LOCALE = {
  en: 'en_US',
  de: 'de_DE',
  fr: 'fr_FR',
  es: 'es_ES',
  it: 'it_IT',
  pt: 'pt_PT',
  pl: 'pl_PL',
  ru: 'ru_RU',
} as const;
const PLAY_URL = 'https://play.google.com/store/apps/details?id=es.fung.app';
const GITHUB_URL = 'https://github.com/lodist/funges';

// npm run build and vitest both run from the repo root (in jsdom,
// import.meta.url is no file: URL).
const ROOT = process.cwd();
type Tree = { [key: string]: string | Tree | Tree[] };
const files = new Map<string, Tree>();
function namespace(lang: string, ns: string): Tree {
  const key = `${lang}/${ns}`;
  if (!files.has(key)) {
    const file = path.join(ROOT, 'src/i18n/locales', lang, `${ns}.json`);
    files.set(key, JSON.parse(fs.readFileSync(file, 'utf8')) as Tree);
  }
  return files.get(key)!;
}

/** i18next's lookup, as far as these pages need it: a dotted key, {{vars}},
 *  English when the language lacks the key. */
function translator(lang: IndexedLanguage) {
  const find = (l: string, ns: string, key: string) =>
    key
      .split('.')
      .reduce<unknown>(
        (node, part) => (node as Record<string, unknown> | undefined)?.[part],
        namespace(l, ns)
      );
  const t = (ns: string, key: string, vars: Record<string, string> = {}) => {
    const value = find(lang, ns, key) ?? find('en', ns, key);
    if (typeof value !== 'string') return '';
    return value.replace(
      /\{\{(\w+)\}\}/g,
      (_, name: string) => vars[name] ?? ''
    );
  };
  const list = (ns: string, key: string) =>
    (find(lang, ns, key) ?? find('en', ns, key) ?? []) as {
      name: string;
      fix: string;
    }[];
  /** A `namespace:key`, as the app writes one. */
  const text = (ref: string) => {
    const [ns, key] = ref.split(/:(.*)/s);
    return t(ns, key);
  };
  return { t, list, text };
}

/** schema.org breadcrumbs: each step a name and a path, the page itself last
 *  and without one. */
const breadcrumbs = (origin: string, steps: [string, string?][]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: steps.map(([name, href], i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name,
    ...(href ? { item: origin + href } : {}),
  })),
});

const escape = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// A line break in a text starts a new line, as on the app's sheet.
const part = (title: string, text: string) =>
  text
    ? `<section><h2>${escape(title)}</h2><p>${escape(text).replace(/\n/g, '<br />')}</p></section>`
    : '';

/** Links to every species or crop page, A to Z: what lets a crawler reach
 *  them all from any one page. */
const links = (title: string, items: { href: string; name: string }[]) =>
  `<nav><h2>${escape(title)}</h2><ul>${items
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(item => `<li><a href="${item.href}">${escape(item.name)}</a></li>`)
    .join('')}</ul></nav>`;

function speciesLinks(lang: IndexedLanguage) {
  const { t } = translator(lang);
  return links(
    t('species', 'page.allSpecies'),
    GENERATED_SPECIES_DATA.map(species => ({
      href: localizedPath(`/species/${species.id}/`, lang),
      name: t('species', `list_of_species.${species.nameKey}`),
    }))
  );
}

function cropLinks(lang: IndexedLanguage) {
  const { t } = translator(lang);
  return links(
    t('huerta', 'page.allCrops'),
    CROPS.map(crop => ({
      href: localizedPath(`/huerta/crops/${crop.id}/`, lang),
      name: t('huerta', `crops.${crop.id}`),
    }))
  );
}

/** The map and photo ID, by the names people search for. */
function terraLinks(lang: IndexedLanguage) {
  const { text } = translator(lang);
  return [
    ['/map/', 'map:title'],
    ['/identify/', 'identify:page.title'],
  ]
    .map(
      ([path_, name]) =>
        `<p><a href="${localizedPath(path_, lang)}">${escape(text(name))}</a></p>`
    )
    .join('');
}

const SEVERITY_LABEL = {
  lethal: 'results.lethalLabel',
  toxic: 'results.toxicLabel',
  inedible: 'results.inedibleLabel',
} as const;
const GUIDE_PARTS = [
  'identify',
  'habitat',
  'season',
  'picking',
  'kitchen',
  'keeps',
];

/** The season atlas's files, which the deploy builds into the site before the
 *  build: the places, and each one's curves by species. */
interface Atlas {
  index: AtlasIndex;
  curves: Map<string, Record<string, AtlasCurve>>;
}
export function readAtlas(outDir: string): Atlas | undefined {
  const read = <T>(name: string): T | undefined => {
    const file = path.join(outDir, 'season-atlas', name);
    return fs.existsSync(file)
      ? (JSON.parse(fs.readFileSync(file, 'utf8')) as T)
      : undefined;
  };
  const index = read<AtlasIndex>('index.json');
  if (!index) return undefined;
  return {
    index,
    curves: new Map(
      index.places.map(place => [
        place.id,
        read<AtlasPlace>(`${place.id}.json`)?.species ?? {},
      ])
    ),
  };
}

/** The atlas's own texts (`data.*`) in a language, as the app says them. */
const atlasSay = (lang: IndexedLanguage): Say => {
  const { t } = translator(lang);
  return (key, vars) => t('common', `data.${key}`, vars);
};

/** A list of season pages: each a link and its months, "Oregon: Sep–Nov". */
const seasonList = (
  title: string,
  items: { href: string; name: string; curve: number[] }[],
  lang: IndexedLanguage
) =>
  items.length
    ? `<section><h2>${escape(title)}</h2><ul>${items
        .map(
          item =>
            `<li><a href="${item.href}">${escape(item.name)}</a>: ${escape(
              curveMonths(item.curve, lang, atlasSay(lang))
            )}</li>`
        )
        .join('')}</ul></section>`
    : '';

/** When a species grows, place by place, as links to its season pages. */
function speciesSeasons(id: string, lang: IndexedLanguage, atlas: Atlas) {
  const { t } = translator(lang);
  return seasonList(
    t('species', 'page.seasons'),
    bestPlaces(
      atlas.index.places,
      place => atlas.curves.get(place)?.[id],
      localPlaces(lang)
    ).map(({ place, entry }) => ({
      href: seasonPage(place.id, id, lang),
      name: placeLabel(place, lang, atlasSay(lang)),
      curve: entry.curve,
    })),
    lang
  );
}

function speciesPage(
  species: (typeof GENERATED_SPECIES_DATA)[number],
  lang: IndexedLanguage,
  photo?: string,
  atlas?: Atlas
): Page {
  const { t } = translator(lang);
  const key = species.nameKey.replace(/\.name$/, '');
  const name = t('species', `list_of_species.${key}.name`);
  const guide = (p: string) =>
    t('species', `list_of_species.${key}.guide.${p}`);
  const lookalikes = lookalikesOf(species);
  const body = [
    `<h1>${escape(name)}</h1>`,
    `<p><i>${escape(species.scientificName)}</i></p>`,
    photo
      ? `<img src="${photo}" alt="${escape(`${name} (${species.scientificName})`)}" />`
      : '',
    `<p>${escape(t('species', `list_of_species.${key}.description`))}</p>`,
    ...GUIDE_PARTS.map(p =>
      part(
        t(
          'species',
          p === 'kitchen' && species.psychoactive
            ? 'guide.medicine'
            : `guide.${p}`
        ),
        guide(p)
      )
    ),
    lookalikes.length
      ? `<section><h2>${escape(t('species', 'sheet.lookalikes'))}</h2><ul>${lookalikes
          .map(toxic => {
            const latin = `<i>${escape(toxic.scientificName)}</i>`;
            const common = t('identify', `toxicity.names.${toxic.id}`);
            return `<li>${
              common === toxic.scientificName
                ? latin
                : `${escape(common)} (${latin})`
            } · ${escape(t('identify', SEVERITY_LABEL[toxic.severity]))}</li>`;
          })
          .join('')}</ul></section>`
      : '',
    `<p>${escape(t('species', 'safetyWarning'))}</p>`,
    atlas ? speciesSeasons(species.id, lang, atlas) : '',
    speciesLinks(lang),
  ];
  const head = speciesHead(species, name, (text, vars) =>
    t('species', `page.${text}`, vars)
  );
  return {
    path: localizedPath(`/species/${species.id}/`, lang),
    lang,
    title: pageTitle(head.title),
    description: head.description,
    body: `<main data-static>${body.join('')}</main>`,
    hreflang: true,
    image: photo,
    preload: photo,
    jsonLd: origin =>
      breadcrumbs(origin, [['Terra', localizedPath('/terra/', lang)], [name]]),
  };
}

function cropPage(crop: (typeof CROPS)[number], lang: IndexedLanguage): Page {
  const { t, list } = translator(lang);
  const name = t('huerta', `crops.${crop.id}`);
  const about = t('huerta', `grow.${crop.id}.about`);
  const guide = GUIDES[crop.id];
  const problems = list('huerta', `grow.${crop.id}.problems`);
  const harvest = [
    t('huerta', `grow.${crop.id}.harvest`),
    t('huerta', `grow.${crop.id}.keeps`),
  ]
    .filter(Boolean)
    .join(' ');
  const body = [
    `<h1>${escape(name)}</h1>`,
    `<p><i>${escape(crop.scientific)}</i></p>`,
    about ? `<p>${escape(about)}</p>` : '',
    guide
      ? part(
          t('huerta', 'grow.care'),
          `${t('huerta', 'grow.facts.water')}: ${t('huerta', `grow.${crop.id}.water`)} ${t('huerta', 'grow.facts.feed')}: ${t('huerta', `grow.${crop.id}.feed`)}`
        )
      : '',
    part(t('huerta', `grow.harvest.${crop.kind}`), harvest),
    problems.length
      ? `<section><h2>${escape(t('huerta', 'grow.problems'))}</h2><ul>${problems
          .map(p => `<li>${escape(`${p.name}. ${p.fix}`)}</li>`)
          .join('')}</ul></section>`
      : '',
    `<p>${escape(t('huerta', 'page.signIn'))}</p>`,
    cropLinks(lang),
  ];
  const vars = {
    name,
    start: t('huerta', `page.start.${crop.how}`),
    end: t('huerta', `page.end.${crop.kind}`),
  };
  return {
    path: localizedPath(`/huerta/crops/${crop.id}/`, lang),
    lang,
    title: pageTitle(t('huerta', 'page.title', vars)),
    // What the page covers, then the crop in its own words (as CropPage).
    description: cropPageDescription(
      `${t('huerta', 'page.description', vars)} ${about}`.trim()
    ),
    body: `<main data-static>${body.join('')}</main>`,
    hreflang: true,
    jsonLd: origin =>
      breadcrumbs(origin, [
        ['Huerta', localizedPath('/huerta/', lang)],
        [name],
      ]),
  };
}

/** The planting calendar, public: a place's year once one is chosen. For
 *  search, what it is and the crops it covers. */
function calendarPage(lang: IndexedLanguage): Page {
  const { t } = translator(lang);
  const description = t('huerta', 'year.description');
  return {
    path: localizedPath('/huerta/planting-calendar/', lang),
    lang,
    title: pageTitle(t('huerta', 'year.seoTitle')),
    description,
    // The page's own heading, as the app shows it.
    body: `<main data-static><h1>${escape(t('huerta', 'year.title'))}</h1><p>${escape(description)}</p><p>${escape(t('huerta', 'year.note'))}</p>${cropLinks(lang)}</main>`,
    hreflang: true,
  };
}

/** The front page's schema.org data: the site's name (what search results
 *  show for it), its logo and the app. */
const site = (origin: string, lang: IndexedLanguage) => ({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${origin}/#website`,
      name: 'Funges',
      alternateName: 'fung.es',
      url: `${origin}/`,
      inLanguage: lang,
      publisher: { '@id': `${origin}/#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${origin}/#organization`,
      name: 'Funges',
      url: `${origin}/`,
      logo: `${origin}/icons/logo_1.png`,
      sameAs: [PLAY_URL, GITHUB_URL],
    },
  ],
});

/** The front pages: the shared one every space opens from, then each
 *  space's own. Each says what it is and links the pages it leads to. */
function frontPage(
  path_: '/' | '/terra/' | '/huerta/',
  lang: IndexedLanguage
): Page {
  const { t } = translator(lang);
  const [title, description, heading, intro, links] = {
    '/': [
      pageTitle(t('common', 'home.metaTitle'), { bare: true }),
      t('common', 'home.metaDescription'),
      t('common', 'common.appDescription'),
      t('common', 'home.metaDescription'),
      terraLinks(lang) + speciesLinks(lang) + cropLinks(lang),
    ],
    '/terra/': [
      pageTitle(t('common', 'home.headline')),
      t('common', 'home.description'),
      t('common', 'home.headline'),
      t('common', 'home.description'),
      terraLinks(lang) + speciesLinks(lang),
    ],
    '/huerta/': [
      pageTitle(t('huerta', 'landing.headline')),
      t('huerta', 'landing.intro'),
      t('huerta', 'landing.headline'),
      t('huerta', 'landing.intro'),
      cropLinks(lang),
    ],
  }[path_];
  return {
    path: localizedPath(path_, lang),
    lang,
    title,
    description,
    body: `<main data-static><h1>${escape(heading)}</h1><p>${escape(intro)}</p>${links}</main>`,
    hreflang: true,
    // The photo the page opens on: the shared front page's first door is
    // Terra's. ponytail: picked on the day of the build; the site builds
    // several times a day, so a new season's photo is at most hours late.
    // Pick it in an inline script if builds ever get rarer.
    preload: `/${heroPhoto(path_ === '/huerta/' ? 'huerta' : 'terra')}`,
    jsonLd: path_ === '/' ? origin => site(origin, lang) : undefined,
  };
}

/** Every indexed page, in every indexed language. */
export function buildPages(photos: Photos = new Map(), atlas?: Atlas): Page[] {
  return INDEXED_LANGUAGES.flatMap(lang => [
    frontPage('/', lang),
    frontPage('/terra/', lang),
    frontPage('/huerta/', lang),
    calendarPage(lang),
    ...GENERATED_SPECIES_DATA.map(species =>
      speciesPage(species, lang, photos.get(species.id), atlas)
    ),
    ...CROPS.map(crop => cropPage(crop, lang)),
  ]);
}

/** Each species page's old path (its id under /species/, in each language)
 *  that is not the page any more, and the path it moved to. */
export function movedPages() {
  return INDEXED_LANGUAGES.flatMap(lang =>
    GENERATED_SPECIES_DATA.map(species => {
      const from = `${lang === 'en' ? '' : `/${lang}`}/species/${species.id}/`;
      return { from, to: localizedPath(from, lang), lang };
    })
  ).filter(page => page.from !== page.to);
}

/** What an old path serves. GitHub Pages can't answer with a redirect, so
 *  the page goes straight on: search engines read an instant refresh as a
 *  permanent move, and the canonical names the new page. */
export const movedPage = (
  to: string,
  lang: IndexedLanguage,
  origin: string
) => `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="utf-8" />
    <title>Funges</title>
    <link rel="canonical" href="${origin}${to}" />
    <meta http-equiv="refresh" content="0; url=${to}" />
  </head>
  <body><a href="${to}">${origin}${to}</a></body>
</html>
`;

/** The app's own pages (APP_PAGES): a head, and their opening text where the
 *  table names it; the app draws the rest. */
export function appPages(): Page[] {
  return APP_PAGES.flatMap(page => {
    const languages = pageLanguages(page.path);
    return languages.map(lang => {
      const { text } = translator(lang);
      const [heading, ...lines] = (page.text ?? []).map(text);
      return {
        path: localizedPath(page.path, lang),
        lang,
        title: pageTitle(text(page.title)),
        description: text(page.description),
        body: heading
          ? `<main data-static><h1>${escape(heading)}</h1>${lines
              .map(line => `<p>${escape(line)}</p>`)
              .join('')}</main>`
          : '',
        hreflang: languages.length > 1,
        noindex: page.noindex,
      };
    });
  });
}

/** The season atlas's pages, each place's species (none without its files): in
 *  English, and a country's in its own languages too. A species hardly ever
 *  recorded in a place shows another climate's season, so that page stays out
 *  of search engines. */
export function atlasPages(
  atlas: Atlas | undefined,
  photos: Photos = new Map()
): Page[] {
  if (!atlas) return [];
  return atlas.index.places.flatMap(place =>
    seasonLanguages(place.id).flatMap(lang =>
      place.species.map(id => atlasPage(atlas, place, id, lang, photos.get(id)))
    )
  );
}

function atlasPage(
  atlas: Atlas,
  place: AtlasPlaceSummary,
  id: string,
  lang: IndexedLanguage,
  photo?: string
): Page {
  const { t } = translator(lang);
  const say = atlasSay(lang);
  const speciesName = (key: string) => {
    const species = GENERATED_SPECIES_DATA.find(s => s.id === key);
    return species ? t('species', `list_of_species.${species.nameKey}`) : key;
  };
  const name = speciesName(id);
  // As the app says it (useInPlace): "Saison du cèpe de Bordeaux en Norvège".
  const heading = `${t('reports', `seasonOf.${id}`) || name} ${
    t('reports', `inPlace.${place.id}`) || `(${placeLabel(place, lang, say)})`
  }`;
  const curves = atlas.curves.get(place.id) ?? {};
  const entry = curves[id];
  const known = (e: AtlasCurve | undefined): e is AtlasCurve =>
    (e?.records ?? 0) >= RARE_RECORDS;
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, lang);
  // The same species across the continent, then the place's other ones: from
  // any season page a crawler (and a reader) gets to all the others.
  const places = atlas.index.places
    .filter(p => p.continent === place.continent && p.id !== place.id)
    .flatMap(p => {
      const there = atlas.curves.get(p.id)?.[id];
      return known(there)
        ? [
            {
              href: seasonPage(p.id, id, lang),
              name: placeLabel(p, lang, say),
              curve: there.curve,
            },
          ]
        : [];
    })
    .sort(byName);
  const others = Object.entries(curves)
    .filter(([key, e]) => key !== id && known(e))
    .map(([key, e]) => ({
      href: seasonPage(place.id, key, lang),
      name: speciesName(key),
      curve: e.curve,
    }))
    .sort(byName);
  const guide = localizedPath(`/species/${id}/`, lang);
  const body = entry
    ? [
        `<h1>${escape(heading)}</h1>`,
        photo ? `<img src="${photo}" alt="${escape(name)}" />` : '',
        `<p>${escape(seasonSentences(entry.curve, lang, say).join(' '))}</p>`,
        `<p>${escape(
          `${say('atlas.note', { species: name })} ${recordsSentence(entry.records, lang, say)}`
        )}</p>`,
        `<p><a href="${guide}">${escape(t('reports', `recognise.${id}`) || name)}</a></p>`,
        seasonList(t('reports', 'season.places.title'), places, lang),
        seasonList(t('reports', 'season.calendar.title'), others, lang),
      ].join('')
    : '';
  return {
    path: seasonPage(place.id, id, lang),
    lang,
    title: pageTitle(
      entry ? atlasTitle(heading, entry.curve, lang, say) : heading
    ),
    description: entry
      ? atlasDescription(heading, entry, lang, say)
      : say('atlas.subtitle'),
    body: body && `<main data-static>${body}</main>`,
    alternates: origin => seasonAlternates(place.id, id, origin),
    noindex: !known(entry),
    image: photo,
    jsonLd: origin =>
      breadcrumbs(origin, [
        ['Terra', localizedPath('/terra/', lang)],
        [name, guide],
        [heading],
      ]),
  };
}

/** A page's language versions; none for a page in one language. */
const pageAlternates = (page: Page, origin: string) =>
  page.alternates?.(origin) ??
  (page.hreflang ? alternates(page.path, origin) : []);

/** The built index.html, made into one page's own HTML. The app drops the
 *  tags its <SEO> writes again when it starts (main.tsx), so they are there
 *  once; the robots tag, the preload and the schema.org data stay. */
export function renderPage(shell: string, page: Page, origin: string): string {
  const head = [
    `<link rel="canonical" href="${origin}${page.path}" />`,
    ...pageAlternates(page, origin).map(
      a => `<link rel="alternate" hreflang="${a.hreflang}" href="${a.href}" />`
    ),
    ...(page.noindex ? ['<meta name="robots" content="noindex" />'] : []),
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Funges" />',
    `<meta property="og:locale" content="${OG_LOCALE[page.lang]}" />`,
    `<meta property="og:title" content="${escape(page.title)}" />`,
    `<meta property="og:description" content="${escape(page.description)}" />`,
    `<meta property="og:url" content="${origin}${page.path}" />`,
    `<meta property="og:image" content="${origin}${page.image ?? SHARE_CARD}" />`,
    // A species photo is square: the small card. The share card is wide.
    `<meta name="twitter:card" content="${page.image ? 'summary' : 'summary_large_image'}" />`,
    ...(page.preload
      ? [
          `<link rel="preload" as="image" href="${page.preload}" fetchpriority="high" />`,
        ]
      : []),
    // Not JavaScript, but Rocket Loader is told to leave it alone anyway.
    ...(page.jsonLd
      ? [
          `<script type="application/ld+json" data-cfasync="false">${JSON.stringify(
            page.jsonLd(origin)
          ).replace(/</g, '\\u003c')}</script>`,
        ]
      : []),
  ].join('\n    ');
  // Replacer functions, not strings: page text may hold `$&` or `$'`, which a
  // replacement string would expand into pieces of the shell.
  return shell
    .replace(/<html lang="[^"]*"/, () => `<html lang="${page.lang}"`)
    .replace(
      /<title>[^<]*<\/title>/,
      () => `<title>${escape(page.title)}</title>`
    )
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
      () => `<meta name="description" content="${escape(page.description)}" />`
    )
    .replace('</head>', () => `    ${head}\n  </head>`)
    .replace(
      '<div id="root"></div>',
      () => `<div id="root">${page.body}</div>`
    );
}

/** sitemap.xml: every page search engines may index, with its language
 *  versions where it has them. */
export function sitemap(pages: Page[], origin: string): string {
  const urls = pages
    .filter(page => !page.noindex)
    .map(
      page =>
        `  <url>\n    <loc>${origin}${page.path}</loc>${pageAlternates(
          page,
          origin
        )
          .map(
            a =>
              `\n    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${a.href}" />`
          )
          .join('')}\n  </url>`
    );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`;
}

/** The app's shell for the service worker, which answers every page it opens
 *  with it (vite.config.ts): the built index.html without a page of its own. */
export const appShell = (shell: string) =>
  shell.replace(
    '</head>',
    () => '    <meta name="robots" content="noindex" />\n  </head>'
  );

/** Writes every page and sitemap.xml. The built index.html becomes the front
 *  page, and app.html keeps the shell, both while the bundle is still open,
 *  so the service worker's precache has them; the rest when it is written. */
export function seoPages({ origin }: { origin: string }): Plugin {
  let outDir = path.join(ROOT, 'dist');
  let shell = '';
  const photos = new Map<string, string>();
  return {
    name: 'seo-pages',
    apply: 'build',
    // After vite:build-html, which emits index.html.
    enforce: 'post',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    generateBundle(_, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset') continue;
        for (const name of file.originalFileNames) {
          const id = /assets\/species\/([^/]+)\.webp$/.exec(name)?.[1];
          if (id) photos.set(id, `/${file.fileName}`);
        }
      }
      const html = bundle['index.html'];
      if (html?.type !== 'asset') return;
      shell = String(html.source);
      html.source = renderPage(shell, frontPage('/', 'en'), origin);
      this.emitFile({
        type: 'asset',
        fileName: 'app.html',
        source: appShell(shell),
      });
    },
    closeBundle() {
      if (!shell) return;
      const atlas = readAtlas(outDir);
      const pages = [
        ...buildPages(photos, atlas),
        ...appPages(),
        ...atlasPages(atlas, photos),
      ];
      for (const page of pages) {
        if (page.path === '/') continue;
        const dir = path.join(outDir, page.path);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, 'index.html'),
          renderPage(shell, page, origin)
        );
      }
      for (const { from, to, lang } of movedPages()) {
        const dir = path.join(outDir, from);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, 'index.html'),
          movedPage(to, lang, origin)
        );
      }
      fs.writeFileSync(
        path.join(outDir, 'sitemap.xml'),
        sitemap(pages, origin)
      );
    },
  };
}
