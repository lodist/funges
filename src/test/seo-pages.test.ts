import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  alternates,
  cropOfPath,
  cropPageDescription,
  huertaPage,
  huertaPageOf,
  INDEXED_LANGUAGES,
  localizedPath,
  menuPath,
  pageTitle,
  pathLanguage,
  seasonAlternates,
  seasonOfPath,
  seasonPage,
  speciesOfPath,
  speciesPage,
  stripLanguage,
  TERRA_PAGES,
  terraPageOf,
} from '@/lib/seo-pages';
import { SPECIES_DATA } from '@/data/species';
import { CROPS } from '@/lib/huerta';
import {
  appPages,
  appShell,
  atlasPages,
  buildPages,
  movedPage,
  movedPages,
  readAtlas,
  renderPage,
  sitemap,
} from '../../scripts/seo-pages';

describe('seo-pages', () => {
  it('puts English at the root and each other language under its code, always with a slash', () => {
    expect(localizedPath('/map', 'en')).toBe('/map/');
    expect(localizedPath('/', 'de')).toBe('/de/');
    expect(localizedPath('/', 'en')).toBe('/');
    expect(localizedPath('/de/terra/', 'pt')).toBe('/pt/terra/');
    expect(localizedPath('/it/recipes/', 'fr')).toBe('/fr/recipes/');
  });

  it('gives the map and photo ID the words people search for', () => {
    expect(localizedPath('/map/', 'de')).toBe('/de/pilzkarte/');
    expect(localizedPath('/de/pilzkarte', 'en')).toBe('/map/');
    expect(localizedPath('/it/riconoscere-funghi/', 'es')).toBe(
      '/es/identificar-setas/'
    );
    expect(terraPageOf('/fr/carte-champignons/')).toBe('map');
    expect(terraPageOf('/identify')).toBe('identify');
    // One language's words under another's code is no page.
    expect(terraPageOf('/fr/pilzkarte/')).toBeUndefined();
    expect(terraPageOf('/de/map/')).toBeUndefined();
    // The menus light the same entry on them.
    expect(menuPath('/de/pilzkarte')).toBe('/map/');
    expect(menuPath('/map')).toBe('/map');
  });

  it("gives a species' page the language's words, from its old path too", () => {
    expect(localizedPath('/species/mushroom/', 'en')).toBe('/species/porcini/');
    expect(localizedPath('/species/mushroom', 'de')).toBe(
      '/de/arten/steinpilz/'
    );
    expect(localizedPath('/de/species/truffle_b/', 'de')).toBe(
      '/de/arten/schwarzer-trueffel/'
    );
    expect(localizedPath('/de/arten/steinpilz/', 'pl')).toBe(
      localizedPath('/species/porcini/', 'pl')
    );
    expect(speciesOfPath('/fr/especes/cepe-de-bordeaux')).toBe('mushroom');
    expect(speciesOfPath('/species/morel/')).toBe('morel');
    for (const path of [
      '/species/',
      '/species/steinpilz/',
      '/de/arten/porcini/',
      '/arten/steinpilz/',
      '/de/especes/steinpilz/',
      '/species/constructor/',
      '/huerta/crops/tomato/',
    ])
      expect(speciesOfPath(path), path).toBeNull();
    // Each page found again from its path, in every language.
    for (const s of SPECIES_DATA)
      for (const lang of INDEXED_LANGUAGES) {
        const page = speciesPage(s.id, lang);
        expect(speciesOfPath(page), page).toBe(s.id);
        expect(localizedPath(`/species/${s.id}/`, lang)).toBe(page);
      }
  });

  it("gives Huerta's pages the language's words", () => {
    expect(localizedPath('/huerta/map', 'de')).toBe('/de/huerta/karte/');
    expect(localizedPath('/de/huerta/gartenplaner/', 'en')).toBe(
      '/huerta/garden-planner/'
    );
    expect(localizedPath('/huerta/planting-calendar/', 'de')).toBe(
      '/de/huerta/pflanzkalender/'
    );
    expect(localizedPath('/de/huerta/pflanzen', 'en')).toBe('/huerta/crops/');
    expect(huertaPage('crops', 'de-CH')).toBe('/de/huerta/pflanzen');
    expect(huertaPage('calendar', 'fr')).toBe('/fr/huerta/calendrier-semis');
    expect(huertaPage('map', 'pt-BR')).toBe('/pt/huerta/mapa');
    expect(huertaPage('planner', 'nl')).toBe('/huerta/garden-planner');
    expect(localizedPath('/es/huerta/mapa/', 'it')).toBe('/it/huerta/mappa/');
    // Which page a path is, only in its own language's words.
    expect(huertaPageOf('/es/huerta/planificador-huerto')).toBe('planner');
    expect(huertaPageOf('/pt/huerta/mapa/')).toBe('map');
    expect(huertaPageOf('/huerta/crops/')).toBe('crops');
    expect(huertaPageOf('/fr/huerta/karte/')).toBeUndefined();
    expect(huertaPageOf('/fr/huerta/settings/')).toBeUndefined();
  });

  it("gives a crop's page the language's words, hyphens between them", () => {
    expect(localizedPath('/huerta/crops/broad_beans/', 'en')).toBe(
      '/huerta/crops/broad-beans/'
    );
    expect(localizedPath('/huerta/crops/broad_beans/', 'de')).toBe(
      '/de/huerta/pflanzen/dicke-bohnen/'
    );
    expect(localizedPath('/de/huerta/pflanzen/moehre/', 'en')).toBe(
      '/huerta/crops/carrot/'
    );
    expect(localizedPath('/de/huerta/pflanzen/moehre/', 'fr')).toBe(
      '/fr/huerta/cultures/carotte/'
    );
    expect(localizedPath('/huerta/crops/marigold/', 'fr')).toBe(
      '/fr/huerta/cultures/oeillet-d-inde/'
    );
    expect(cropOfPath('/es/huerta/cultivos/habas/')).toBe('broad_beans');
    expect(cropOfPath('/it/huerta/colture/pomodoro')).toBe('tomato');
    expect(
      alternates('/de/huerta/pflanzen/dicke-bohnen/', 'https://www.fung.es')
    ).toEqual(alternates('/huerta/crops/broad-beans/', 'https://www.fung.es'));
    // Its crop from any form of its path; none for an unknown word.
    expect(cropOfPath('/huerta/crops/brussels-sprouts')).toBe(
      'brussels_sprouts'
    );
    expect(cropOfPath('/de/huerta/pflanzen/rosenkohl/')).toBe(
      'brussels_sprouts'
    );
    expect(cropOfPath('/de/huerta/crops/tomato/')).toBe('tomato');
    for (const path of [
      '/huerta/crops/',
      '/huerta/crops/constructor/',
      '/de/huerta/pflanzen/tomato/',
      // Another language's words: no page.
      '/fr/huerta/pflanzen/tomate/',
      '/de/huerta/cultures/ail/',
      '/huerta/cultures/ail/',
      '/species/mushroom/',
    ])
      expect(cropOfPath(path), path).toBeNull();
  });

  it('reads the language from the path, null when unprefixed', () => {
    expect(pathLanguage('/de/huerta/crops/tomato/')).toBe('de');
    expect(pathLanguage('/de')).toBe('de');
    expect(pathLanguage('/pt/huerta/')).toBe('pt');
    expect(pathLanguage('/en/species/')).toBeNull();
    expect(pathLanguage('/species/porcini/')).toBeNull();
    expect(pathLanguage('/delete-account/')).toBeNull();
    expect(pathLanguage('/')).toBeNull();
    expect(stripLanguage('/de/arten/steinpilz/')).toBe('/arten/steinpilz/');
    expect(stripLanguage('/de')).toBe('/');
  });

  it('lists every language and x-default, the same set from each version', () => {
    const fromEn = alternates('/species/porcini/', 'https://www.fung.es');
    const fromDe = alternates('/de/arten/steinpilz/', 'https://www.fung.es');
    expect(fromEn).toEqual(fromDe);
    expect(alternates('/species/mushroom/', 'https://www.fung.es')).toEqual(
      fromEn
    );
    expect(fromEn.map(a => a.hreflang)).toEqual([
      'en',
      'de',
      'fr',
      'es',
      'it',
      'pt',
      'pl',
      'ru',
      'x-default',
    ]);
    expect(fromEn[1].href).toBe('https://www.fung.es/de/arten/steinpilz/');
    expect(fromEn[4].href).toBe('https://www.fung.es/it/specie/porcino/');
    expect(fromEn[6].href).toBe(
      `https://www.fung.es${speciesPage('mushroom', 'pl')}`
    );
    expect(fromEn[7].href).toBe('https://www.fung.es/ru/vidy/belyy-grib/');
    expect(fromEn[8].href).toBe('https://www.fung.es/species/porcini/');
  });

  it('formats titles once for the app and the static pages', () => {
    expect(pageTitle('Porcini')).toBe('Porcini · Funges');
    expect(
      pageTitle('Funges: foraging map and garden planner', { bare: true })
    ).toBe('Funges: foraging map and garden planner');
  });

  it('cuts a description at its last sentence within 160 characters', () => {
    const short = 'Grown for its fruit. Easy in a pot.';
    expect(cropPageDescription(short)).toBe(short);
    const long = `${'A'.repeat(100)}. ${'B'.repeat(100)}.`;
    expect(cropPageDescription(long)).toBe(`${'A'.repeat(100)}.`);
  });
});

describe('buildPages', () => {
  const pages = buildPages();

  it('has every species and crop in every indexed language', () => {
    for (const lang of INDEXED_LANGUAGES) {
      for (const s of SPECIES_DATA)
        expect(
          pages.some(p => p.path === localizedPath(`/species/${s.id}/`, lang)),
          `${lang} ${s.id}`
        ).toBe(true);
      for (const c of CROPS)
        expect(
          pages.some(
            p => p.path === localizedPath(`/huerta/crops/${c.id}/`, lang)
          ),
          `${lang} ${c.id}`
        ).toBe(true);
    }
  });

  it('gives each page a unique title and a description under 160 characters', () => {
    const titles = pages.map(p => p.title);
    expect(titles.filter((t, i) => titles.indexOf(t) !== i)).toEqual([]);
    for (const p of pages) {
      expect(p.title, p.path).not.toMatch(/^ ·|\{\{/);
      expect(p.description.length, p.path).toBeGreaterThan(0);
      expect(p.description.length, p.path).toBeLessThanOrEqual(160);
    }
  });

  it('writes each page in its language with its links and text', () => {
    const shell =
      '<html lang="en"><head><title>x</title>\n<meta name="description" content="y" />\n</head><body><div id="root"></div></body></html>';
    const page = pages.find(p => p.path === '/de/arten/steinpilz/')!;
    const html = renderPage(shell, page, 'https://www.fung.es');
    expect(html).toContain('<html lang="de"');
    expect(html).toContain('<h1>Steinpilz</h1>');
    expect(html).toContain(
      'rel="canonical" href="https://www.fung.es/de/arten/steinpilz/"'
    );
    expect(html).toContain('hreflang="x-default"');
    expect(html).not.toContain('<title>x</title>');
  });

  it("writes a psychoactive species' page without the kitchen", () => {
    for (const lang of ['en', 'de'] as const) {
      const page = pages.find(
        p => p.path === localizedPath('/species/liberty_cap/', lang)
      )!;
      expect(page.description).toMatch(/Psilocybin/i);
      expect(page.description).not.toMatch(/kitchen|Küche/);
    }
    const en = pages.find(p => p.path === speciesPage('liberty_cap', 'en'))!;
    expect(en.body).toContain('<h2>Medicine</h2>');
    expect(en.body).not.toContain('<h2>Cooking</h2>');
    expect(en.body).toContain('Pholiotina rugosa');
  });

  it("writes a page's text as it is, dollar signs too", () => {
    const shell =
      '<html lang="en"><head><title>x</title>\n<meta name="description" content="y" />\n</head><body><div id="root"></div></body></html>';
    const page = { ...pages[0], body: "<p>$& $' $$ $1</p>" };
    expect(renderPage(shell, page, 'https://www.fung.es')).toContain(
      `<div id="root"><p>$& $' $$ $1</p></div>`
    );
  });
});

describe('every page the site serves', () => {
  const ORIGIN = 'https://www.fung.es';
  const shell =
    '<html lang="en"><head><title>x</title>\n<meta name="description" content="y" />\n</head><body><div id="root"></div></body></html>';
  const indexed = buildPages();
  const apps = appPages();
  const pages = [...indexed, ...apps];
  const page = (p: string) => pages.find(x => x.path === p)!;

  // Each of these once got a copy of the front page in the deploy, or a
  // reload, a shared link or a morning alert landed on 404.html.
  it('writes every route the app has, in its own folder', () => {
    const paths = new Set(pages.map(p => p.path));
    for (const route of [
      'data',
      'data/forecast-test',
      'data/mushroom-year',
      'data/seasons',
      'data/since-you-were-born',
      'delete-account',
      'huerta',
      'huerta/account',
      'huerta/instructions',
      'huerta/settings',
      'huerta/map',
      'huerta/garden-planner',
      'huerta/signin',
      'huerta/crops',
      'huerta/planting-calendar',
      'de/huerta/pflanzen',
      'de/huerta/karte',
      'de/huerta/gartenplaner',
      'de/huerta/pflanzkalender',
      'fr/huerta/cultures',
      'es/huerta/mapa',
      'it/huerta/pianificatore-orto',
      'pt/huerta/calendario-plantio',
      'identify',
      'impressum',
      'instructions',
      'map',
      'offline',
      'play',
      'privacy-policy',
      'recipes',
      'settings',
      'species',
      'support',
      'termsuse',
      'worth-foraging-now',
    ])
      expect(paths.has(`/${route}/`), route).toBe(true);
  });

  it('gives each app page its own title and a description that fits', () => {
    const titles = pages.map(p => p.title);
    expect(titles.filter((t, i) => titles.indexOf(t) !== i)).toEqual([]);
    for (const p of apps) {
      expect(p.title, p.path).not.toBe(page('/').title);
      expect(p.description.length, p.path).toBeGreaterThan(20);
      expect(p.description.length, p.path).toBeLessThanOrEqual(160);
    }
    expect(page('/de/huerta/karte/').lang).toBe('de');
    expect(page('/fr/huerta/carte/').lang).toBe('fr');
    expect(page('/de/pilzkarte/').lang).toBe('de');
    expect(page('/de/pilzkarte/').title).toMatch(/^Pilzkarte/);
    expect(page('/map/').hreflang).toBe(true);
    expect(page('/recipes/').hreflang).toBe(false);
    expect(page('/huerta/crops/').hreflang).toBe(true);
  });

  it('lists what search engines may index, and nothing else', () => {
    const xml = sitemap(pages, ORIGIN);
    for (const p of ['/settings/', '/offline/', '/huerta/crops/'])
      expect(xml, p).not.toContain(`<loc>${ORIGIN}${p}</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/map/</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/huerta/instructions/</loc>`);
    // Behind sign-in, but found for "garden planner": the sign-in screen
    // says what they do.
    expect(xml).toContain(`<loc>${ORIGIN}/huerta/garden-planner/</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/de/huerta/karte/</loc>`);
    expect(xml).toContain(
      `<loc>${ORIGIN}/huerta/planting-calendar/</loc>\n    <xhtml:link rel="alternate" hreflang="en"`
    );
    expect(xml).toContain(
      `hreflang="de" href="${ORIGIN}/de/huerta/pflanzkalender/"`
    );
    expect(xml).toContain(`<loc>${ORIGIN}/es/huerta/cultivos/habas/</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/fr/especes/cepe-de-bordeaux/</loc>`);
    expect(xml).not.toContain('/species/mushroom/');
  });

  it('writes share tags with full URLs, and noindex where asked', () => {
    const recipes = renderPage(shell, page('/recipes/'), ORIGIN);
    expect(recipes).toContain(
      `property="og:image" content="${ORIGIN}/share.jpg"`
    );
    expect(recipes).toContain(
      'name="twitter:card" content="summary_large_image"'
    );
    expect(recipes).not.toContain('hreflang');
    expect(recipes).not.toContain('noindex');
    expect(renderPage(shell, page('/settings/'), ORIGIN)).toContain(
      '<meta name="robots" content="noindex" />'
    );
    expect(appShell(shell)).toContain(
      '<meta name="robots" content="noindex" />'
    );
  });

  it("tells search engines the site's name, and each guide's place in it", () => {
    const front = renderPage(shell, page('/'), ORIGIN);
    const data = JSON.parse(
      /<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/.exec(
        front
      )![1]
    );
    expect(data['@graph'][0]).toMatchObject({
      '@type': 'WebSite',
      name: 'Funges',
    });
    expect(front).toContain('rel="canonical" href="https://www.fung.es/"');
    expect(front).toContain('rel="preload" as="image" href="/landing/');
    const porcini = renderPage(shell, page('/de/arten/steinpilz/'), ORIGIN);
    expect(porcini).toContain('"item":"https://www.fung.es/de/terra/"');
    expect(porcini).toContain('"name":"Steinpilz"');
  });

  it("names a species' photo and shares it, when the build knows it", () => {
    const [chant] = buildPages(
      new Map([['chant', '/assets/chant-x.webp']])
    ).filter(p => p.path === speciesPage('chant', 'en'));
    const html = renderPage(shell, chant, ORIGIN);
    expect(html).toContain(
      '<img src="/assets/chant-x.webp" alt="Golden Chanterelle (Cantharellus cibarius)"'
    );
    expect(html).toContain(
      `property="og:image" content="${ORIGIN}/assets/chant-x.webp"`
    );
    expect(html).toContain('name="twitter:card" content="summary"');
  });

  it("sends each species' old path on to its new page", () => {
    const moved = movedPages();
    const paths = new Set(pages.map(p => p.path));
    expect(moved).toContainEqual({
      from: '/species/mushroom/',
      to: '/species/porcini/',
      lang: 'en',
    });
    expect(moved).toContainEqual({
      from: '/de/species/truffle_b/',
      to: '/de/arten/schwarzer-trueffel/',
      lang: 'de',
    });
    // An English id that is already its word keeps its page.
    expect(moved.some(m => m.from === '/species/morel/')).toBe(false);
    for (const m of moved) {
      expect(paths.has(m.to), m.to).toBe(true);
      expect(paths.has(m.from), m.from).toBe(false);
    }
    const html = movedPage('/de/arten/steinpilz/', 'de', ORIGIN);
    expect(html).toContain('<html lang="de">');
    expect(html).toContain(
      `rel="canonical" href="${ORIGIN}/de/arten/steinpilz/"`
    );
    expect(html).toContain('content="0; url=/de/arten/steinpilz/"');
  });

  describe('the season atlas', () => {
    const autumn = [0, 0, 0, 0, 0, 0.1, 0.6, 1, 0.8, 0.5, 0, 0];
    const place = (id: string, iso: string, name: string) => ({
      id,
      kind: 'country',
      iso,
      name,
      continent: 'EU',
      species: ['mushroom', 'chant'],
    });
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-'));
    const without = readAtlas(dist);
    const dir = path.join(dist, 'season-atlas');
    fs.mkdirSync(dir);
    fs.writeFileSync(
      path.join(dir, 'index.json'),
      JSON.stringify({
        places: [
          place('czech-republic', 'CZ', 'Czech Republic'),
          place('germany', 'DE', 'Germany'),
        ],
        slugs: { mushroom: 'porcini' },
      })
    );
    for (const [id, records] of [
      ['czech-republic', 1996],
      ['germany', 5156],
    ] as const)
      fs.writeFileSync(
        path.join(dir, `${id}.json`),
        JSON.stringify({
          species: {
            mushroom: { records, curve: autumn },
            chant: {
              records: id === 'czech-republic' ? 3 : 2782,
              curve: autumn,
            },
          },
        })
      );
    const atlas = readAtlas(dist);
    const pages = atlasPages(
      atlas,
      new Map([['mushroom', '/assets/porcini-x.webp']])
    );
    const at = (p: string) => pages.find(page => page.path === p)!;

    it('has its pages from its files, none without them', () => {
      expect(atlasPages(without)).toEqual([]);
      const porcini = at('/data/seasons/czech-republic/porcini/');
      // The country's name as the app shows it, so the built title is the
      // app's; the months people search for in the title itself.
      expect(porcini.title).toBe(
        'Porcini season in Czechia (Jul–Oct, peak in Aug) · Funges'
      );
      expect(porcini.description).toBe(
        'Porcini season in Czechia. It peaks in August. The main season is Jul–Oct. Based on 1,996 recorded finds since 2010.'
      );
      expect(porcini.noindex).toBe(false);
      // Hardly ever recorded there: out of search engines and the sitemap.
      const chant = at('/data/seasons/czech-republic/golden-chanterelle/');
      expect(chant.noindex).toBe(true);
      const xml = sitemap([porcini, chant], ORIGIN);
      expect(xml).toContain('/data/seasons/czech-republic/porcini/');
      expect(xml).not.toContain(
        '/data/seasons/czech-republic/golden-chanterelle/'
      );
    });

    it("says when, and links the other places and the place's other mushrooms", () => {
      const html = renderPage(
        shell,
        at('/data/seasons/germany/porcini/'),
        ORIGIN
      );
      expect(html).toContain('<h1>Porcini season in Germany</h1>');
      expect(html).toContain('It peaks in August.');
      expect(html).toContain(
        '<a href="/data/seasons/czech-republic/porcini/">Czechia</a>: Jul–Oct'
      );
      expect(html).toContain(
        '<a href="/data/seasons/germany/golden-chanterelle/">Golden Chanterelle</a>'
      );
      expect(html).toContain('<a href="/species/porcini/">');
      expect(html).toContain(
        `property="og:image" content="${ORIGIN}/assets/porcini-x.webp"`
      );
      // A page search engines don't keep is nowhere to be sent to.
      expect(html).not.toContain(
        '/data/seasons/czech-republic/golden-chanterelle/'
      );
    });

    it('gives a country its pages in its own language, each naming the other', () => {
      const de = at('/de/saison/deutschland/steinpilz/');
      expect(de.lang).toBe('de');
      expect(de.title).toMatch(/^Steinpilz-Saison in Deutschland \(Jul–Okt/);
      const html = renderPage(shell, de, ORIGIN);
      expect(html).toContain('<html lang="de"');
      for (const page of [de, at('/data/seasons/germany/porcini/')]) {
        const made = renderPage(shell, page, ORIGIN);
        expect(made).toContain(
          `hreflang="de" href="${ORIGIN}/de/saison/deutschland/steinpilz/"`
        );
        expect(made).toContain(
          `hreflang="x-default" href="${ORIGIN}/data/seasons/germany/porcini/"`
        );
        expect(made).not.toContain('hreflang="fr"');
      }
      // Nobody asks for Czechia in German: English only, no hreflang.
      expect(pages.some(p => p.path.includes('tschechien'))).toBe(false);
      expect(
        renderPage(shell, at('/data/seasons/czech-republic/porcini/'), ORIGIN)
      ).not.toContain('hreflang');
    });

    it("lists a species' places on its page, the language's own first", () => {
      const made = buildPages(new Map(), atlas);
      const body = (p: string) => made.find(page => page.path === p)!.body;
      const de = body('/de/arten/steinpilz/');
      const own = de.indexOf('href="/de/saison/deutschland/steinpilz/"');
      const other = de.indexOf('href="/data/seasons/czech-republic/porcini/"');
      expect(own).toBeGreaterThan(0);
      expect(other).toBeGreaterThan(own);
      // No curve, no list.
      expect(body('/species/nettle/')).not.toContain('/data/seasons/');
    });
  });

  it("knows a season page's place and species in any language", () => {
    expect(seasonOfPath('/data/seasons/california/golden-chanterelle')).toEqual(
      { place: 'california', species: 'chant' }
    );
    expect(seasonOfPath('/pt/epoca/portugal/sancha/')).toEqual({
      place: 'portugal',
      species: 'saffron_milk_cap',
    });
    // An unknown species keeps its place, whose usual one then opens.
    expect(seasonOfPath('/data/seasons/maine/unicorn/')).toEqual({
      place: 'maine',
      species: undefined,
    });
    for (const p of [
      '/de/saison/frankreich/steinpilz/',
      '/de/saison/deutschland/porcini/',
      '/fr/saison/deutschland/steinpilz/',
      '/de/data/seasons/germany/steinpilz/',
      '/saison/deutschland/steinpilz/',
      '/data/seasons/',
      '/huerta/crops/tomato/',
      '/de/huerta/pflanzen/tomate/',
    ])
      expect(seasonOfPath(p), p).toBeNull();
    expect(seasonPage('switzerland', 'mushroom', 'fr')).toBe(
      '/fr/saison/suisse/cepe-de-bordeaux/'
    );
    expect(seasonPage('norway', 'mushroom', 'de')).toBe(
      '/data/seasons/norway/porcini/'
    );
    // Choosing another language on it, and hreflang.
    expect(localizedPath('/it/stagione/svizzera/porcino/', 'en')).toBe(
      '/data/seasons/switzerland/porcini/'
    );
    expect(
      seasonAlternates('switzerland', 'mushroom', ORIGIN).map(a => a.hreflang)
    ).toEqual(['en', 'de', 'fr', 'it', 'x-default']);
    expect(seasonAlternates('norway', 'mushroom', ORIGIN)).toEqual([]);
  });

  it('puts poisonous look-alikes first where a species has them', () => {
    const sancha = page('/pt/especies/sancha/');
    expect(sancha.title).toBe(
      'Sancha (Lactarius deliciosus): sósias venenosos, época e habitat · Funges'
    );
    expect(sancha.description).toContain('Lactarius torminosus');
    // Only a bitter bolete or none at all: no word of poison.
    expect(page('/species/dandelion/').title).toBe(
      'Dandelion (Taraxacum officinale): season, habitat and look-alikes · Funges'
    );
  });

  it('gives the map and photo ID text before the app draws them, and links to both', () => {
    expect(page('/identify/').title).toMatch(/^Mushroom identifier by picture/);
    for (const lang of INDEXED_LANGUAGES)
      for (const path_ of [TERRA_PAGES.map[lang], TERRA_PAGES.identify[lang]]) {
        expect(page(`${path_}/`).body, path_).toContain('<h1>');
        for (const front of ['/', '/terra/'])
          expect(page(localizedPath(front, lang)).body, path_).toContain(
            `href="${path_}/"`
          );
      }
  });
});
