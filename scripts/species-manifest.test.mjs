import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  checkRepository,
  generate,
  LOCALES,
  REGIONS,
  scaffold,
  SCORING_FILE,
  validateManifests,
} from './species-manifest.mjs';

function manifest(overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'chant',
    scientificName: 'Cantharellus cibarius',
    catalog: {
      enabled: true,
      order: 0,
      translationKey: 'chant',
      category: 'mushroom',
      emoji: '🍄',
      season: 'summer-fall',
      habitat: 'forest',
      image: { path: 'src/assets/species/chant.webp' },
    },
    locales: Object.fromEntries(
      LOCALES.map(locale => [
        locale,
        {
          // Its own name per species: two can't share a page's word.
          name: `${overrides.id === undefined ? 'Chant' : overrides.id} ${locale}`,
          description: 'Description',
          howTo: 'Instructions',
        },
      ])
    ),
    identification: { enabled: false },
    forecast: { enabled: false },
    ...overrides,
  };
}

function entry(data, directory = data.id) {
  return {
    data,
    directory,
    filename: `content/species/${directory}/species.json`,
  };
}

function webp(width = 32, height = 32) {
  const bytes = Buffer.alloc(30);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(22, 4);
  bytes.write('WEBPVP8X', 8);
  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);
  return bytes;
}

function scoring(overrides = {}) {
  return {
    optimal_temp: 18,
    temp_sigma: 5,
    min_temp: 5,
    max_temp: 28,
    optimal_alt: 500,
    alt_sigma: 800,
    optimal_humidity: 80,
    humidity_sigma: 15,
    optimal_pH: 6,
    pH_sigma_near: 1,
    pH_sigma_far: 2,
    pH_range_near: [5, 7],
    optimal_soil_temp: 16,
    soil_temp_sigma: 4,
    min_cumulative_rain: 20,
    weather_preference: { rain_first: true },
    wind_sensitive: false,
    season_months: [6, 7, 8],
    water_relevance: false,
    sea_relevance: false,
    ...overrides,
  };
}

// chant is the declared style template species (STYLE_TEMPLATE_SPECIES in
// species-manifest.mjs), so the fixture mirrors the repo: a forecast species
// available in every region, whose layers every generated layer is cloned from.
function forecast(availableIn = REGIONS) {
  return {
    enabled: true,
    routeToDish: false,
    dataColumns: [],
    empiricalSeason: { enabled: false, taxonKeys: [], references: [] },
    rangePrior: { taxonKeys: [] },
    regions: Object.fromEntries(
      REGIONS.map(region => [
        region,
        availableIn.includes(region)
          ? {
              available: true,
              landCover: [10],
              landCoverScheme:
                { NE: 'CORINE', SE: 'CORINE', ANZ: 'ANZ', RU: 'CORINE' }[
                  region
                ] ?? 'NLCD',
              scoringReferences: ['https://example.test/research'],
            }
          : { available: false },
      ])
    ),
  };
}

function fixtureRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'funges-species-'));
  fs.mkdirSync(path.join(root, 'content/species/chant'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'content/species/chant/species.json'),
    JSON.stringify(manifest({ forecast: forecast() }))
  );
  fs.mkdirSync(path.join(root, 'src/assets/species'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/assets/species/chant.webp'), webp());
  for (const locale of LOCALES) {
    const dir = path.join(root, `src/i18n/locales/${locale}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'species.json'),
      JSON.stringify({ title: 'preserved', list_of_species: {} })
    );
  }
  fs.mkdirSync(path.join(root, 'public'), { recursive: true });
  const layers = REGIONS.flatMap(region => {
    const code = region.toLowerCase();
    return [
      {
        id: `chant_${code}`,
        type: 'fill',
        source: `overlay-${code}`,
        paint: { 'fill-opacity': ['get', 'chant_score'] },
      },
      {
        id: `chant_${code}_numbers`,
        type: 'symbol',
        source: `overlay-${code}`,
        layout: { 'text-field': ['get', 'chant_score'] },
      },
    ];
  });
  layers.push(
    {
      id: 'deleted-species_ne',
      type: 'fill',
      source: 'overlay-ne',
      paint: { 'fill-opacity': ['get', 'deleted-species_score'] },
    },
    {
      id: 'deleted-species_ne_numbers',
      type: 'symbol',
      source: 'overlay-ne',
      layout: { 'text-field': ['get', 'deleted-species_score'] },
    }
  );
  const style = JSON.stringify({ version: 8, sources: {}, layers });
  for (const name of [
    'funges_style.json',
    'funges_style_dark.json',
    'funges_style_positron.json',
    'funges_style_darkmatter.json',
    'funges_style_topographic.json',
  ]) {
    fs.writeFileSync(path.join(root, 'public', name), style);
  }
  fs.mkdirSync(path.join(root, 'src/data'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'src/data/bioclip-labels.ts'),
    "export const BIOCLIP_LABELS = [{ scientificName: 'Cantharellus cibarius', kind: 'catalog' }];\nexport const BIOCLIP_EMBEDDING_DIM = 1;\n"
  );
  fs.writeFileSync(
    path.join(root, 'src/assets/bioclip_text_embeddings.f16.bin'),
    Buffer.alloc(2)
  );
  fs.writeFileSync(
    path.join(root, 'src/data/bioclip-labels-anz.ts'),
    "export const BIOCLIP_LABELS_ANZ = [{ scientificName: 'Example australis', kind: 'other' }];\n"
  );
  fs.writeFileSync(
    path.join(root, 'src/assets/bioclip_text_embeddings_anz.f16.bin'),
    Buffer.alloc(2)
  );
  return root;
}

function addForecastSpecies(root) {
  const data = manifest({
    id: 'new-species',
    scientificName: 'Example species',
    catalog: {
      ...manifest().catalog,
      order: 1,
      translationKey: 'new-species',
      image: { path: 'src/assets/species/new-species.webp' },
    },
    forecast: {
      ...forecast(REGIONS.filter(region => region !== 'USW')),
      routeToDish: true,
      empiricalSeason: {
        enabled: true,
        taxonKeys: [123],
        references: ['https://www.gbif.org/species/123'],
      },
    },
  });
  const directory = path.join(root, 'content/species/new-species');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'species.json'), JSON.stringify(data));
  fs.writeFileSync(
    path.join(root, 'src/assets/species/new-species.webp'),
    webp()
  );
}

test('accepts a complete catalog-only manifest', () => {
  assert.deepEqual(
    validateManifests([entry(manifest())], process.cwd(), {
      checkImages: false,
    }),
    []
  );
});

test('rejects ambiguous names, an unapproved safety gate, and incomplete forecast config', () => {
  const first = manifest({
    identification: {
      enabled: true,
      label: 'Cantharellus cibarius',
      rank: 'species',
      safetyReview: { status: 'pending', references: [] },
    },
  });
  const second = manifest({
    id: 'other',
    catalog: { ...manifest().catalog, order: 1, translationKey: 'other' },
    forecast: {
      enabled: true,
      regions: { NE: { available: true, landCover: [] } },
    },
  });
  const errors = validateManifests(
    [entry(first), entry(second)],
    process.cwd(),
    { checkImages: false, scoring: {} }
  ).join('\n');
  assert.match(errors, /ambiguous scientific\/BioCLIP name/);
  assert.match(errors, /approved toxic-lookalike safety review/);
  assert.match(errors, /landCover is required/);
  assert.match(errors, /species_scoring\.json: other\.NE is missing/);
  assert.match(errors, /forecast\.regions\.USW is required/);
});

test('season months are months of regions the species grows in, the best among them', () => {
  const data = manifest({ forecast: forecast(['NE']) });
  const [grows, away] = ['NE', 'USW'];
  const errors = () =>
    validateManifests([entry(data)], process.cwd(), {
      checkImages: false,
    }).join('\n');

  data.catalog.seasonMonths = { [grows]: [11, 12, 1] };
  data.catalog.bestMonths = { [grows]: [12] };
  assert.doesNotMatch(errors(), /Months/);

  data.catalog.bestMonths = { [grows]: [2] };
  assert.match(errors(), /bestMonths\.\w+ must be in its seasonMonths/);

  data.catalog.seasonMonths = { [grows]: [0, 13], [away]: [5] };
  assert.match(errors(), /seasonMonths\.\w+ must be different months 1-12/);
  assert.match(errors(), /is not a region it grows in/);
});

test('rejects duplicate IDs, incorrect image names, and oversized images', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'funges-invalid-'));
  fs.mkdirSync(path.join(root, 'src/assets/species'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'src/assets/species/wrong.webp'),
    webp(513, 32)
  );
  const first = manifest({
    catalog: {
      ...manifest().catalog,
      image: { path: 'src/assets/species/wrong.webp' },
    },
  });
  const second = manifest({
    catalog: { ...manifest().catalog, order: 1 },
  });
  const errors = validateManifests(
    [entry(first), entry(second, 'other')],
    root
  ).join('\n');
  assert.match(errors, /duplicate id/);
  assert.match(errors, /catalog\.image\.path must be/);
  assert.match(errors, /image is missing/);
  assert.match(errors, /at most 512px/);
});

test('scaffold chooses the next catalog order and includes every forecast region', () => {
  const root = fixtureRoot();
  const filename = scaffold('new-species', root, { forecast: true });
  const data = JSON.parse(fs.readFileSync(filename, 'utf8'));
  assert.equal(data.catalog.order, 1);
  assert.equal(data.catalog.image.path, 'src/assets/species/new-species.webp');
  assert.deepEqual(Object.keys(data.forecast.regions), REGIONS);
  assert.equal(data.forecast.regions.NE.available, false);
  assert.deepEqual(Object.keys(data.forecast.regions.NE), ['available']);
});

test('generation is deterministic and preserves non-species locale content', async () => {
  const root = fixtureRoot();
  await generate(root);
  const first = fs.readFileSync(
    path.join(root, 'src/generated/species-catalog.ts'),
    'utf8'
  );
  const locale = JSON.parse(
    fs.readFileSync(path.join(root, 'src/i18n/locales/en/species.json'), 'utf8')
  );
  await generate(root);
  assert.equal(
    fs.readFileSync(
      path.join(root, 'src/generated/species-catalog.ts'),
      'utf8'
    ),
    first
  );
  assert.equal(locale.title, 'preserved');
  assert.equal(locale.list_of_species.chant.name, 'Chant en');
});

test('forecast generation emits only available regional parameters and map layers', async () => {
  const root = fixtureRoot();
  addForecastSpecies(root);
  await generate(root);
  const registry = JSON.parse(
    fs.readFileSync(
      path.join(root, 'backend/generated/species_registry.json'),
      'utf8'
    )
  );
  // The scoring parameters stay in the private scoring file.
  assert.equal('scoring' in registry.species['new-species'].regions.NE, false);
  assert.equal('USW' in registry.species['new-species'].regions, false);
  const routeConfig = fs.readFileSync(
    path.join(root, 'src/generated/route-to-dish-species.ts'),
    'utf8'
  );
  assert.match(routeConfig, /new-species_score/);
  assert.match(routeConfig, /'new-species en'/);
  for (const name of [
    'funges_style.json',
    'funges_style_dark.json',
    'funges_style_positron.json',
    'funges_style_darkmatter.json',
    'funges_style_topographic.json',
  ]) {
    const style = JSON.parse(
      fs.readFileSync(path.join(root, 'public', name), 'utf8')
    );
    const ids = new Set(style.layers.map(layer => layer.id));
    assert.equal(ids.has('deleted-species_ne'), false);
    assert.equal(ids.has('deleted-species_ne_numbers'), false);
    const overlayLayers = style.layers.filter(layer =>
      String(layer.source).startsWith('overlay-')
    );
    const lastFill = overlayLayers.findLastIndex(
      layer => layer.type === 'fill'
    );
    const firstSymbol = overlayLayers.findIndex(
      layer => layer.type === 'symbol'
    );
    assert.ok(
      lastFill < firstSymbol,
      'all fills must remain below symbol layers'
    );
    for (const region of REGIONS.map(value => value.toLowerCase())) {
      const expected = region !== 'usw';
      assert.equal(ids.has(`new-species_${region}`), expected);
      assert.equal(ids.has(`new-species_${region}_numbers`), expected);
    }
  }
});

function composite(members = ['chant', 'new-species'], regions = {}) {
  return manifest({
    id: 'all-kinds',
    scientificName: 'Examplea',
    catalog: {
      ...manifest().catalog,
      order: 2,
      translationKey: 'all-kinds',
      image: { path: 'src/assets/species/all-kinds.webp' },
    },
    forecast: {
      enabled: true,
      routeToDish: false,
      dataColumns: ['All Kinds'],
      compositeOf: members,
      empiricalSeason: { enabled: false, taxonKeys: [], references: [] },
      rangePrior: { taxonKeys: [] },
      regions: Object.fromEntries(
        REGIONS.map(region => [region, regions[region] ?? { available: true }])
      ),
    },
  });
}

test('a composite takes its members land cover and is drawn like a species', async () => {
  const root = fixtureRoot();
  addForecastSpecies(root);
  fs.mkdirSync(path.join(root, 'content/species/all-kinds'));
  fs.writeFileSync(
    path.join(root, 'content/species/all-kinds/species.json'),
    JSON.stringify(composite())
  );
  fs.writeFileSync(
    path.join(root, 'src/assets/species/all-kinds.webp'),
    webp()
  );
  await generate(root);
  const registry = JSON.parse(
    fs.readFileSync(
      path.join(root, 'backend/generated/species_registry.json'),
      'utf8'
    )
  );
  const regions = registry.species['all-kinds'].regions;
  assert.deepEqual(regions.NE, {
    landCover: [10],
    landCoverScheme: 'CORINE',
    compositeOf: ['chant', 'new-species'],
  });
  assert.deepEqual(regions.USW.compositeOf, ['chant']); // new-species is not in USW
  const style = JSON.parse(
    fs.readFileSync(path.join(root, 'public/funges_style.json'), 'utf8')
  );
  const ids = new Set(style.layers.map(layer => layer.id));
  for (const region of REGIONS.map(value => value.toLowerCase()))
    assert.ok(
      ids.has(`all-kinds_${region}`) && ids.has(`all-kinds_${region}_numbers`)
    );
});

test('rejects a composite of unknown members or with settings of its own', () => {
  const chant = manifest({ forecast: forecast() });
  const lost = composite(['chant', 'missing']);
  const own = composite(['chant'], {
    NE: { available: true, landCover: [10], landCoverScheme: 'CORINE' },
  });
  const errors = validateManifests(
    [
      entry(chant),
      entry(lost),
      entry({ ...own, id: 'own-kinds' }, 'own-kinds'),
    ],
    process.cwd(),
    { checkImages: false }
  ).join('\n');
  assert.match(errors, /compositeOf: missing must be a forecast species/);
  assert.match(errors, /landCover is not allowed in a composite/);
});

test('an exactTaxa species keeps its GBIF keys to itself', () => {
  const genus = { ...forecast(), rangePrior: { taxonKeys: [9623860] } };
  const errors = validateManifests(
    [
      entry(manifest({ forecast: { ...genus, exactTaxa: true } })),
      entry({ ...manifest({ forecast: genus }), id: 'other' }, 'other'),
    ],
    process.cwd(),
    { checkImages: false }
  ).join('\n');
  assert.match(errors, /forecast\.exactTaxa: other uses the same GBIF keys/);
});

test('a composite region can leave members out', async () => {
  const root = fixtureRoot();
  addForecastSpecies(root);
  fs.mkdirSync(path.join(root, 'content/species/all-kinds'));
  fs.writeFileSync(
    path.join(root, 'content/species/all-kinds/species.json'),
    JSON.stringify(
      composite(undefined, {
        NE: { available: true, without: ['new-species'] },
      })
    )
  );
  fs.writeFileSync(
    path.join(root, 'src/assets/species/all-kinds.webp'),
    webp()
  );
  await generate(root);
  const registry = JSON.parse(
    fs.readFileSync(
      path.join(root, 'backend/generated/species_registry.json'),
      'utf8'
    )
  );
  assert.deepEqual(registry.species['all-kinds'].regions.NE.compositeOf, [
    'chant',
  ]);

  const chant = manifest({ forecast: forecast() });
  const stray = composite(['chant'], {
    NE: { available: true, without: ['parsley'] },
  });
  const plain = manifest({
    id: 'plain',
    forecast: {
      ...forecast(),
      regions: {
        ...forecast().regions,
        NE: { ...forecast().regions.NE, without: ['chant'] },
      },
    },
  });
  const errors = validateManifests(
    [entry(chant), entry(stray), entry(plain, 'plain')],
    process.cwd(),
    { checkImages: false }
  ).join('\n');
  assert.match(errors, /without: parsley is not in compositeOf/);
  assert.match(errors, /without is only for a composite/);
});

test('route-to-dish requires explicit manifest opt-in', async () => {
  const root = fixtureRoot();
  addForecastSpecies(root);
  const filename = path.join(root, 'content/species/new-species/species.json');
  const data = JSON.parse(fs.readFileSync(filename, 'utf8'));
  data.forecast.routeToDish = false;
  fs.writeFileSync(filename, JSON.stringify(data));

  await generate(root);

  const routeConfig = fs.readFileSync(
    path.join(root, 'src/generated/route-to-dish-species.ts'),
    'utf8'
  );
  assert.doesNotMatch(routeConfig, /new-species_score/);
});

test('checks the private scoring file and keeps scoring out of the manifests', () => {
  const regions = forecast().regions;
  regions.NE = { available: false };
  regions.SE.scoring = scoring();
  const errors = validateManifests(
    [
      entry(
        manifest({
          forecast: {
            enabled: true,
            empiricalSeason: { enabled: false, taxonKeys: [], references: [] },
            regions,
          },
        })
      ),
    ],
    process.cwd(),
    {
      checkImages: false,
      scoring: {
        chant: {
          NE: scoring(),
          SE: scoring({ rain_delay_days: 40 }),
          USE: scoring({ optimal_temp: 1000 }),
          USW: scoring({ hosts: ['oak_hickory', 'picea'] }),
        },
      },
    }
  ).join('\n');

  assert.match(
    errors,
    /SE\.scoring belongs in backend\/generated\/species_scoring\.json/
  );
  assert.match(errors, /chant\.NE is not an available region/);
  assert.match(errors, /chant\.USE\.optimal_temp must be between/);
  assert.match(errors, /forecast\.rangePrior\.taxonKeys must contain/);
  assert.match(errors, /chant\.USW\.hosts must list distinct classes/);
  assert.match(
    errors,
    /chant\.SE\.rain_delay_days must be a whole number of days from 0 to 30/
  );
});

test('repository check reads the scoring file where it is present', async () => {
  const root = fixtureRoot();
  await generate(root);
  fs.writeFileSync(
    path.join(root, SCORING_FILE),
    JSON.stringify({
      chant: { NE: scoring(), SE: scoring(), USE: scoring(), ANZ: scoring() },
    })
  );
  assert.deepEqual(await checkRepository(root), [
    `${SCORING_FILE}: chant.USW is missing`,
  ]);
});

test('repository check is read-only', async () => {
  const root = fixtureRoot();
  await generate(root);
  const tracked = [
    'src/generated/species-catalog.ts',
    'backend/generated/species_registry.json',
    'backend/tools/generated_catalog.py',
    'src/i18n/locales/en/species.json',
    'public/funges_style.json',
  ];
  const before = new Map(
    tracked.map(filename => [
      filename,
      fs.readFileSync(path.join(root, filename)),
    ])
  );
  assert.deepEqual(await checkRepository(root), []);
  for (const [filename, contents] of before)
    assert.deepEqual(fs.readFileSync(path.join(root, filename)), contents);
});

test('repository check flags a style layer with no manifest behind it', async () => {
  const root = fixtureRoot();
  addForecastSpecies(root);
  await generate(root);
  const filename = path.join(root, 'public/funges_style.json');
  const style = JSON.parse(fs.readFileSync(filename, 'utf8'));
  style.layers.push({
    id: 'orphan_ne',
    type: 'fill',
    source: 'overlay-ne',
    paint: { 'fill-opacity': ['get', 'orphan_score'] },
  });
  fs.writeFileSync(filename, JSON.stringify(style));

  assert.match(
    (await checkRepository(root)).join('\n'),
    /funges_style\.json: forecast layers are stale/
  );
});

test('rejects a style template species that is not available anywhere', () => {
  const errors = validateManifests(
    [entry(manifest({ forecast: forecast([]) }))],
    process.cwd(),
    { checkImages: false }
  ).join('\n');

  assert.match(errors, /chant is the declared style template/);
});

test('a region the template species is not on gets its layers from another region, on its own source', async () => {
  const root = fixtureRoot();
  addForecastSpecies(root);
  const chantFile = path.join(root, 'content/species/chant/species.json');
  const chant = JSON.parse(fs.readFileSync(chantFile, 'utf8'));
  chant.forecast.regions.ANZ = { available: false };
  fs.writeFileSync(chantFile, JSON.stringify(chant));
  for (const name of fs.readdirSync(path.join(root, 'public'))) {
    const file = path.join(root, 'public', name);
    const style = JSON.parse(fs.readFileSync(file, 'utf8'));
    style.layers = style.layers.filter(
      layer => !layer.id.startsWith('chant_anz')
    );
    style.sources['overlay-anz'] = {
      type: 'vector',
      url: 'pmtiles://example.test/anz.pmtiles',
    };
    fs.writeFileSync(file, JSON.stringify(style));
  }
  await generate(root);
  const style = JSON.parse(
    fs.readFileSync(path.join(root, 'public/funges_style.json'), 'utf8')
  );
  const layers = new Map(style.layers.map(layer => [layer.id, layer]));
  assert.equal(layers.get('new-species_anz')?.source, 'overlay-anz');
  assert.equal(layers.get('new-species_anz_numbers')?.source, 'overlay-anz');
  assert.ok(!layers.has('chant_anz'));
  assert.deepEqual(await checkRepository(root), []);
});

test('generation keeps non-species layers that share the overlay sources', async () => {
  const root = fixtureRoot();
  addForecastSpecies(root);
  await generate(root);
  const filename = path.join(root, 'public/funges_style.json');
  const style = JSON.parse(fs.readFileSync(filename, 'utf8'));
  style.layers.push({
    id: 'forecast_outline',
    type: 'line',
    source: 'overlay-ne',
  });
  fs.writeFileSync(filename, JSON.stringify(style));

  assert.deepEqual(
    (await checkRepository(root)).filter(error =>
      error.includes('funges_style.json')
    ),
    []
  );
  await generate(root);
  const ids = JSON.parse(fs.readFileSync(filename, 'utf8')).layers.map(
    layer => layer.id
  );
  assert.ok(ids.includes('forecast_outline'), 'outline layer must survive');
});

test('generation restores the manifest layer order and the check reports it', async () => {
  const root = fixtureRoot();
  addForecastSpecies(root);
  await generate(root);
  const filename = path.join(root, 'public/funges_style.json');
  const style = JSON.parse(fs.readFileSync(filename, 'utf8'));
  const order = style.layers.map(layer => layer.id);
  const [a, b] = [order.indexOf('chant_ne'), order.indexOf('new-species_ne')];
  [style.layers[a], style.layers[b]] = [style.layers[b], style.layers[a]];
  fs.writeFileSync(filename, JSON.stringify(style));

  assert.match(
    (await checkRepository(root)).join('\n'),
    /funges_style\.json: forecast layers are stale/
  );
  await generate(root);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(filename, 'utf8')).layers.map(layer => layer.id),
    order
  );
});

test('repository check detects BioCLIP label and embedding drift', async () => {
  const root = fixtureRoot();
  await generate(root);
  fs.writeFileSync(
    path.join(root, 'src/assets/bioclip_text_embeddings.f16.bin'),
    Buffer.alloc(4)
  );
  assert.match(
    (await checkRepository(root)).join('\n'),
    /BioCLIP label\/embedding drift/
  );
});

test('repository check covers the Australia and New Zealand label list', async () => {
  const root = fixtureRoot();
  await generate(root);
  const labels = path.join(root, 'src/data/bioclip-labels-anz.ts');
  fs.writeFileSync(
    labels,
    "export const BIOCLIP_LABELS_ANZ = [{ scientificName: 'Cantharellus cibarius', kind: 'other' }];\n"
  );
  assert.match(
    (await checkRepository(root)).join('\n'),
    /Cantharellus cibarius is listed twice \(bioclip-labels-anz\.ts\)/
  );
  fs.rmSync(labels);
  assert.match(
    (await checkRepository(root)).join('\n'),
    /missing or unreadable \(bioclip-labels-anz\.ts\)/
  );
});

test('a psychoactive species is flagged in the catalog and never routed to dishes', async () => {
  const flagged = manifest({
    catalog: { ...manifest().catalog, psychoactive: true },
  });
  assert.deepEqual(
    validateManifests([entry(flagged)], process.cwd(), { checkImages: false }),
    []
  );
  const routed = manifest({
    catalog: { ...manifest().catalog, psychoactive: true },
    forecast: { ...forecast(), routeToDish: true },
  });
  assert.match(
    validateManifests([entry(routed)], process.cwd(), {
      checkImages: false,
    }).join('\n'),
    /psychoactive species is never routed to dishes/
  );
  const notTrue = manifest({
    catalog: { ...manifest().catalog, psychoactive: false },
  });
  assert.match(
    validateManifests([entry(notTrue)], process.cwd(), {
      checkImages: false,
    }).join('\n'),
    /catalog\.psychoactive must be true or left out/
  );

  const root = fixtureRoot();
  const file = path.join(root, 'content/species/chant/species.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.catalog.psychoactive = true;
  fs.writeFileSync(file, JSON.stringify(data));
  await generate(root);
  const catalog = fs.readFileSync(
    path.join(root, 'src/generated/species-catalog.ts'),
    'utf8'
  );
  assert.match(catalog, /psychoactive: true/);
});

test('a cold floor is two rising temperatures', () => {
  const check = (line, key = 'cold_floor') =>
    validateManifests(
      [entry(manifest({ forecast: forecast() }))],
      process.cwd(),
      {
        checkImages: false,
        scoring: {
          chant: Object.fromEntries(
            REGIONS.map(region => [region, scoring({ [key]: line })])
          ),
        },
      }
    ).join(' ');
  assert.doesNotMatch(check([-1.8, 1.5]), /cold_floor/);
  assert.match(check([1.5, -1.8]), /cold_floor/);
  assert.match(check([1.5]), /cold_floor/);
  assert.doesNotMatch(check([1, 4], 'cold_floor_air'), /cold_floor/);
  assert.match(check([4, 1], 'cold_floor_air'), /cold_floor_air/);
});

test('a climate gate maps known normals to two different values', () => {
  const check = gate =>
    validateManifests(
      [entry(manifest({ forecast: forecast() }))],
      process.cwd(),
      {
        checkImages: false,
        scoring: {
          chant: Object.fromEntries(
            REGIONS.map(region => [region, scoring({ climate_gate: gate })])
          ),
        },
      }
    ).join(' ');
  assert.doesNotMatch(
    check({ summer_tmean: [20.7, 18.7], autumn_rain: [1.03, 1.71] }),
    /climate_gate/
  );
  assert.doesNotMatch(
    check({ winter_tmean: [3, 7], local_summer_tmean: [14, 17] }),
    /climate_gate/
  );
  assert.match(check({ summer_tmean: [18.7, 18.7] }), /climate_gate/);
  assert.match(check({ july_rain: [1, 2] }), /climate_gate/);
  assert.match(check({}), /climate_gate/);
});
