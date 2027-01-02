/**
 * The pages search engines index, in their languages: English at today's URLs,
 * each other language under its code (/de, /fr…). Shared by the app (canonical,
 * hreflang, titles) and the build step that writes each page's static HTML
 * (scripts/seo-pages.ts), so it imports nothing through `@/`.
 */
import { CROP_SLUGS } from './crop-slugs';
import { SPECIES_WORDS } from '../generated/species-words';

export const INDEXED_LANGUAGES = [
  'en',
  'de',
  'fr',
  'es',
  'it',
  'pt',
  'pl',
  'ru',
] as const;
export type IndexedLanguage = (typeof INDEXED_LANGUAGES)[number];

const withSlash = (path: string) => (path.endsWith('/') ? path : `${path}/`);

/** The language a path is in when it has a language prefix; null for English. */
export function pathLanguage(pathname: string): IndexedLanguage | null {
  const first = pathname.split('/')[1];
  return INDEXED_LANGUAGES.find(l => l !== 'en' && l === first) ?? null;
}

/** The indexed language a page's links use for an app language: its own
 *  (de-CH reads as de), or English. */
export const indexedLanguage = (lang: string): IndexedLanguage =>
  INDEXED_LANGUAGES.find(l => l === lang.split('-')[0]) ?? 'en';

/** The path without its language prefix, ending in a slash. */
export function stripLanguage(pathname: string): string {
  const lang = pathLanguage(pathname);
  return withSlash(lang ? pathname.slice(lang.length + 1) || '/' : pathname);
}

/** Huerta's pages, each in the language's own words: /de/huerta/karte. */
export const HUERTA_PAGES = {
  crops: {
    en: '/huerta/crops',
    de: '/de/huerta/pflanzen',
    fr: '/fr/huerta/cultures',
    es: '/es/huerta/cultivos',
    it: '/it/huerta/colture',
    pt: '/pt/huerta/culturas',
    pl: '/pl/huerta/uprawy',
    ru: '/ru/huerta/kultury',
  },
  map: {
    en: '/huerta/map',
    de: '/de/huerta/karte',
    fr: '/fr/huerta/carte',
    es: '/es/huerta/mapa',
    it: '/it/huerta/mappa',
    pt: '/pt/huerta/mapa',
    pl: '/pl/huerta/mapa',
    ru: '/ru/huerta/karta',
  },
  planner: {
    en: '/huerta/garden-planner',
    de: '/de/huerta/gartenplaner',
    fr: '/fr/huerta/planificateur-potager',
    es: '/es/huerta/planificador-huerto',
    it: '/it/huerta/pianificatore-orto',
    pt: '/pt/huerta/planejador-horta',
    pl: '/pl/huerta/planer-ogrodu',
    ru: '/ru/huerta/planirovshchik-ogoroda',
  },
  calendar: {
    en: '/huerta/planting-calendar',
    de: '/de/huerta/pflanzkalender',
    fr: '/fr/huerta/calendrier-semis',
    es: '/es/huerta/calendario-siembra',
    it: '/it/huerta/calendario-semine',
    pt: '/pt/huerta/calendario-plantio',
    pl: '/pl/huerta/kalendarz-siewu',
    ru: '/ru/huerta/kalendar-posadok',
  },
} as const satisfies Record<string, Record<IndexedLanguage, string>>;
/** A Huerta page's path for an app language, in its words. Typed as a plain
 *  path: the router knows these by their `/$lang/huerta/$page` pattern. */
export const huertaPage = (
  page: keyof typeof HUERTA_PAGES,
  language: string
): string => HUERTA_PAGES[page][indexedLanguage(language)];

/** Terra's map and photo ID in the words people search for in each language
 *  ("Pilzkarte", "pilze bestimmen"). They are for arriving from a search: the
 *  app's own links stay at /map and /identify, so a link passed on opens in
 *  the reader's language, not the sender's. */
export const TERRA_PAGES = {
  map: {
    en: '/map',
    de: '/de/pilzkarte',
    fr: '/fr/carte-champignons',
    es: '/es/mapa-setas',
    it: '/it/mappa-funghi',
    pt: '/pt/mapa-cogumelos',
    pl: '/pl/mapa-grzybow',
    ru: '/ru/karta-gribov',
  },
  identify: {
    en: '/identify',
    de: '/de/pilze-bestimmen',
    fr: '/fr/identifier-champignon',
    es: '/es/identificar-setas',
    it: '/it/riconoscere-funghi',
    pt: '/pt/identificar-cogumelos',
    pl: '/pl/rozpoznawanie-grzybow',
    ru: '/ru/opredelit-grib',
  },
} as const satisfies Record<string, Record<IndexedLanguage, string>>;

/** The pages with words of their own in each language's path. */
const WORDED_PAGE = new Map(
  [...Object.values(HUERTA_PAGES), ...Object.values(TERRA_PAGES)].flatMap(
    page =>
      INDEXED_LANGUAGES.map(lang => [stripLanguage(page[lang]), page] as const)
  )
);
const pageOf =
  <Page extends string>(pages: Record<Page, Record<IndexedLanguage, string>>) =>
  (pathname: string) => {
    const lang = pathLanguage(pathname) ?? 'en';
    return (Object.keys(pages) as Page[]).find(
      page => withSlash(pages[page][lang]) === withSlash(pathname)
    );
  };
/** Which Huerta page a path is, in its language's words; undefined for none. */
export const huertaPageOf = pageOf(HUERTA_PAGES);
/** Which of Terra's two a path is, the same way. */
export const terraPageOf = pageOf(TERRA_PAGES);

// A crop's page has the language's own words in its path, which search
// engines read: /huerta/crops/broad-beans/, /de/huerta/pflanzen/dicke-bohnen/
// (a hyphen keeps two words apart, an underscore runs them together).
const CROP_PAGE = /^\/huerta\/([^/]+)\/([^/]+)\/$/;
const CROP_IDS = new Set(Object.keys(CROP_SLUGS.de));
const CROP_BY_WORD = Object.fromEntries(
  Object.entries(CROP_SLUGS).map(([lang, words]) => [
    lang,
    new Map(Object.entries(words).map(([id, word]) => [word, id])),
  ])
);
const listWord = (lang: IndexedLanguage) =>
  HUERTA_PAGES.crops[lang].split('/').pop();
const cropPath = (id: string, lang: IndexedLanguage) =>
  lang === 'en'
    ? `/huerta/crops/${id.replace(/_/g, '-')}/`
    : `${HUERTA_PAGES.crops[lang]}/${CROP_SLUGS[lang][id]}/`;

/** The crop a page's path is for, in any language and under its older
 *  forms (its id, the English words under /de); null for any other page. */
export function cropOfPath(pathname: string): string | null {
  const match = CROP_PAGE.exec(stripLanguage(pathname));
  if (!match) return null;
  const [, list, word] = match;
  const lang = pathLanguage(pathname);
  const id =
    list === 'crops'
      ? word.replace(/-/g, '_')
      : lang && list === listWord(lang)
        ? CROP_BY_WORD[lang]?.get(word)
        : undefined;
  return id && CROP_IDS.has(id) ? id : null;
}

// A species' page, like a crop's, has the language's words in its path: the
// folder and the species' name (/species/porcini/, /de/arten/steinpilz/).
// Until Dec 2026 it was the species' id under /species/ in every language.
export const SPECIES_FOLDER = {
  en: 'species',
  de: 'arten',
  fr: 'especes',
  es: 'especies',
  it: 'specie',
  pt: 'especies',
  pl: 'gatunki',
  ru: 'vidy',
} as const satisfies Record<IndexedLanguage, string>;
const SPECIES_PAGE = /^\/([^/]+)\/([^/]+)\/$/;
const SPECIES_BY_WORD = Object.fromEntries(
  INDEXED_LANGUAGES.map(lang => [
    lang,
    new Map(Object.entries(SPECIES_WORDS).map(([id, w]) => [w[lang], id])),
  ])
) as Record<IndexedLanguage, Map<string, string>>;
const speciesPath = (id: string, lang: IndexedLanguage) =>
  lang === 'en'
    ? `/species/${SPECIES_WORDS[id].en}/`
    : `/${lang}/${SPECIES_FOLDER[lang]}/${SPECIES_WORDS[id][lang]}/`;

/** The species a page's path is for, in any language and under its old form
 *  (its id under /species/); null for any other page. */
export function speciesOfPath(pathname: string): string | null {
  const match = SPECIES_PAGE.exec(stripLanguage(pathname));
  if (!match) return null;
  const [, folder, word] = match;
  const lang = pathLanguage(pathname) ?? 'en';
  const id =
    folder === SPECIES_FOLDER[lang] ? SPECIES_BY_WORD[lang].get(word) : null;
  if (id) return id;
  return folder === 'species' &&
    Object.prototype.hasOwnProperty.call(SPECIES_WORDS, word)
    ? word
    : null;
}

/** A species page's path for an app language, in its words. */
export const speciesPage = (id: string, language: string): string =>
  speciesPath(id, indexedLanguage(language));

// The season atlas (/data/seasons/california/golden-chanterelle/) is in
// English, but a country has its pages in its own languages too, in their
// words: /de/saison/deutschland/steinpilz/. Not every place in every language:
// thousands of pages nobody looks for would weigh on the ones people do.
const SEASON_FOLDER = {
  de: 'saison',
  fr: 'saison',
  es: 'temporada',
  it: 'stagione',
  pt: 'epoca',
  pl: 'sezon',
  ru: 'sezon',
} as const satisfies Record<Exclude<IndexedLanguage, 'en'>, string>;
type LocalLanguage = keyof typeof SEASON_FOLDER;
/** Each country's word in its own languages' paths. */
const SEASON_PLACES: Record<string, Partial<Record<LocalLanguage, string>>> = {
  germany: { de: 'deutschland' },
  austria: { de: 'oesterreich' },
  switzerland: {
    de: 'schweiz',
    fr: 'suisse',
    it: 'svizzera',
  },
  france: { fr: 'france' },
  belgium: { fr: 'belgique' },
  luxembourg: {
    de: 'luxemburg',
    fr: 'luxembourg',
  },
  spain: { es: 'espana' },
  italy: { it: 'italia' },
  portugal: { pt: 'portugal' },
  poland: { pl: 'polska' },
  russia: { ru: 'rossiya' },
  belarus: { ru: 'belarus' },
};
const isLocal = (lang: IndexedLanguage): lang is LocalLanguage => lang !== 'en';

/** A place's word in a language's own season paths; undefined where the place
 *  has none in that language. */
const localPlace = (place: string, language: string): string | undefined => {
  const lang = indexedLanguage(language);
  return isLocal(lang) ? SEASON_PLACES[place]?.[lang] : undefined;
};

/** The languages a place's season pages are written in. */
export const seasonLanguages = (place: string): IndexedLanguage[] =>
  INDEXED_LANGUAGES.filter(l => l === 'en' || localPlace(place, l));

/** The places with season pages in a language of their own. */
export const localPlaces = (language: string): string[] =>
  Object.keys(SEASON_PLACES).filter(place => localPlace(place, language));

/** A season page's path for an app language: the country's own page in it,
 *  else the English one, which the app shows in the visitor's language. */
export function seasonPage(
  place: string,
  species: string,
  language: string
): string {
  const lang = indexedLanguage(language);
  const words = SPECIES_WORDS[species];
  const local = localPlace(place, lang);
  return local && words && isLocal(lang)
    ? `/${lang}/${SEASON_FOLDER[lang]}/${local}/${words[lang]}/`
    : `/data/seasons/${place}/${words?.en ?? species}/`;
}

const SEASON_PAGE = /^\/(?:data\/seasons|([^/]+))\/([^/]+)\/([^/]+)\/$/;
/** The place and species a season page's path is for, in any language; null
 *  for any other page. The English path may name a species we don't know (the
 *  page then opens another of the place's). */
export function seasonOfPath(
  pathname: string
): { place: string; species: string | undefined } | null {
  const lang = pathLanguage(pathname) ?? 'en';
  const match = SEASON_PAGE.exec(stripLanguage(pathname));
  if (!match) return null;
  const [, folder, placeWord, speciesWord] = match;
  const species = SPECIES_BY_WORD[lang].get(speciesWord);
  if (!isLocal(lang))
    return folder === undefined ? { place: placeWord, species } : null;
  if (folder !== SEASON_FOLDER[lang] || !species) return null;
  const place = Object.keys(SEASON_PLACES).find(
    id => SEASON_PLACES[id][lang] === placeWord
  );
  return place ? { place, species } : null;
}

/** The path the menus know a page by: a species' or season page, the map or
 *  photo ID in another language sits under the same entry as the English one. */
export const menuPath = (pathname: string): string =>
  pathLanguage(pathname) &&
  (seasonOfPath(pathname) || speciesOfPath(pathname) || terraPageOf(pathname))
    ? localizedPath(pathname, 'en')
    : pathname;

/** hreflang links for a country's season page; none for a place that has it
 *  in English only. */
export function seasonAlternates(
  place: string,
  species: string,
  origin: string
) {
  const languages = seasonLanguages(place);
  if (languages.length < 2) return [];
  const href = (lang: IndexedLanguage) =>
    origin + seasonPage(place, species, lang);
  return [
    ...languages.map(lang => ({ hreflang: lang as string, href: href(lang) })),
    { hreflang: 'x-default', href: href('en') },
  ];
}

/** A page's path in a language, ending in a slash (GitHub Pages serves folders). */
export function localizedPath(path: string, lang: IndexedLanguage): string {
  const bare = stripLanguage(path);
  const crop = cropOfPath(path);
  if (crop) return cropPath(crop, lang);
  const species = speciesOfPath(path);
  if (species) return speciesPath(species, lang);
  const season = seasonOfPath(path);
  if (season?.species) return seasonPage(season.place, season.species, lang);
  const worded = WORDED_PAGE.get(bare);
  if (worded) return withSlash(worded[lang]);
  return lang === 'en' ? bare : `/${lang}${bare}`;
}

/** hreflang links for a page: each indexed language, then x-default = English. */
export function alternates(path: string, origin: string) {
  return [
    ...INDEXED_LANGUAGES.map(lang => ({
      hreflang: lang,
      href: origin + localizedPath(path, lang),
    })),
    { hreflang: 'x-default', href: origin + localizedPath(path, 'en') },
  ];
}

/** The app's own pages, beside the ones written from the catalog. The build
 *  gives each its own head, so a shared link or a search engine reading the
 *  HTML sees the page, not the front page: `title` and `description` are the
 *  `namespace:key` its <SEO> shows. The pages in HUERTA_PAGES and TERRA_PAGES
 *  are written in every indexed language. `noindex` keeps a page out of
 *  search engines and the sitemap. */
export interface AppPage {
  path: string;
  title: string;
  description: string;
  /** The page's heading and opening lines, for a page people search for: its
   *  HTML then has text before the app draws it. */
  text?: string[];
  noindex?: boolean;
}
export const APP_PAGES: AppPage[] = [
  {
    path: '/map/',
    title: 'map:title',
    description: 'map:description',
    text: ['map:title', 'map:description'],
  },
  {
    path: '/worth-foraging-now/',
    title: 'common:worthForagingNow.seoTitle',
    description: 'common:worthForagingNow.description',
  },
  {
    path: '/identify/',
    title: 'identify:page.seoTitle',
    description: 'identify:page.seoDescription',
    text: [
      'identify:page.title',
      'identify:page.lead',
      'identify:page.seoDescription',
      'identify:page.onDevice',
      'identify:page.noUpload',
      'identify:page.offline',
    ],
  },
  {
    path: '/recipes/',
    title: 'recipes:seoTitle',
    description: 'recipes:description',
  },
  {
    path: '/play/',
    title: 'common:game.seoTitle',
    description: 'common:game.seoDescription',
  },
  {
    path: '/species/',
    title: 'species:seoTitle',
    description: 'species:description',
  },
  {
    path: '/data/',
    title: 'common:data.seoTitle',
    description: 'common:data.seoDescription',
  },
  {
    path: '/instructions/',
    title: 'instructions:seoTitle',
    description: 'instructions:seoDescription',
  },
  {
    path: '/support/',
    title: 'support:seoTitle',
    description: 'support:seoDescription',
  },
  {
    path: '/impressum/',
    title: 'impressum:title',
    description: 'impressum:seoDescription',
  },
  {
    path: '/privacy-policy/',
    title: 'privacy:title',
    description: 'privacy:seoDescription',
  },
  {
    path: '/termsuse/',
    title: 'terms:title',
    description: 'terms:seoDescription',
  },
  // Behind sign-in (HuertaGate): a search engine would see the sign-in
  // screen. The public crop pages and the calendar are the ones to find.
  {
    path: '/huerta/crops/',
    title: 'huerta:seoTitle',
    description: 'huerta:description',
    noindex: true,
  },
  // Behind sign-in too, but their sign-in screen says what they do under
  // this title (HuertaSignIn), for searches like "garden planner".
  {
    path: '/huerta/map/',
    title: 'huerta:map.title',
    description: 'huerta:map.description',
  },
  {
    path: '/huerta/garden-planner/',
    title: 'huerta:planner.seoTitle',
    description: 'huerta:planner.description',
  },
  {
    path: '/huerta/instructions/',
    title: 'instructions:huerta.seoTitle',
    description: 'instructions:huerta.subtitle',
  },
  {
    path: '/data/since-you-were-born/',
    title: 'lifetime:seoTitle',
    description: 'lifetime:seoDescription',
  },
  {
    path: '/data/mushroom-year/',
    title: 'reports:year.seoTitleAll',
    description: 'reports:year.seoDescription',
  },
  {
    path: '/data/forecast-test/',
    title: 'reports:test.seoTitle',
    description: 'reports:test.seoDescription',
  },
  // Opens the atlas's first place and species, whose page is the one to find.
  {
    path: '/data/seasons/',
    title: 'common:data.tabs.seasons',
    description: 'common:data.atlas.subtitle',
    noindex: true,
  },
  {
    path: '/settings/',
    title: 'settings:title',
    description: 'common:common.appDescription',
    noindex: true,
  },
  {
    path: '/huerta/settings/',
    title: 'settings:huertaTitle',
    description: 'common:common.appDescription',
    noindex: true,
  },
  // Each visitor's own places: empty for a search engine.
  {
    path: '/spots/',
    title: 'spots:title',
    description: 'spots:description',
    noindex: true,
  },
  {
    path: '/offline/',
    title: 'offline:title',
    description: 'offline:description',
    noindex: true,
  },
  {
    path: '/delete-account/',
    title: 'privacy:deleteAccount.title',
    description: 'privacy:deleteAccount.intro',
    noindex: true,
  },
  {
    path: '/huerta/signin/',
    title: 'huerta:page.signIn',
    description: 'common:common.appDescription',
    noindex: true,
  },
  {
    path: '/huerta/account/',
    title: 'sidebar:account',
    description: 'common:common.appDescription',
    noindex: true,
  },
];

/** The languages a page is written in: Huerta's pages, the map and photo ID in
 *  each, the rest in English (the app shows them in the visitor's language at
 *  the same URL). */
export const pageLanguages = (path: string): readonly IndexedLanguage[] =>
  WORDED_PAGE.has(stripLanguage(path)) ? INDEXED_LANGUAGES : ['en'];

/** "<title> · Funges"; `bare` for a title that already names Funges. */
export const pageTitle = (title: string, { bare = false } = {}) =>
  bare ? title : `${title} · Funges`;

/** A description search engines show in full: the text up to its last whole
 *  sentence within 160 characters (all of it when shorter). */
export function cropPageDescription(text: string, max = 160): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.'));
  return end > 40
    ? cut.slice(0, end + 1)
    : `${cut.slice(0, max - 1).trimEnd()}…`;
}
