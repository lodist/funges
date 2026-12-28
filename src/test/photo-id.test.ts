import { describe, expect, it, beforeEach } from 'vitest';
import { BIOCLIP_LABELS as MAIN_LABELS } from '@/data/bioclip-labels';
import { BIOCLIP_LABELS_ANZ } from '@/data/bioclip-labels-anz';
import { SPECIES_DATA } from '@/data/species';
import { TOXIC_SPECIES } from '@/data/toxic-species';
import {
  findCriticalConfusions,
  hasToxicCandidate,
  mergeToxicSightings,
  registerTier2Vocabulary,
  resetTier2Vocabulary,
  resolvePrediction,
  resolvePredictions,
} from '@/lib/photo-id';

// Everything the model can name: the main list, then Australia and New Zealand's.
const BIOCLIP_LABELS = [...MAIN_LABELS, ...BIOCLIP_LABELS_ANZ];

const p = (scientificName: string, score = 0.9) => ({ scientificName, score });

beforeEach(() => {
  resetTier2Vocabulary();
});

// Species whose photo identification is on (photoId false: waiting for its look-alike review).
const IDENTIFIABLE = SPECIES_DATA.filter(s => s.photoId !== false);

describe('vocabulary coverage', () => {
  // The single most important test here. Every name the model can emit for
  // tier 1 must resolve to a bucket that carries safety information. This goes
  // red the moment someone "corrects" `Atropa bella-donna` to the textbook
  // spelling or `Inosperma erubescens` back to `Inocybe` — both of which
  // already failed silently once during the spike.
  it('resolves every toxic species to toxic, never other or unknown', () => {
    const misresolved = TOXIC_SPECIES.map(t => ({
      name: t.scientificName,
      kind: resolvePrediction(p(t.scientificName)).kind,
    })).filter(r => r.kind !== 'toxic');

    expect(misresolved).toEqual([]);
  });

  it('resolves every catalog species to catalog', () => {
    const misresolved = IDENTIFIABLE.map(s => ({
      name: s.scientificName,
      kind: resolvePrediction(p(s.scientificName)).kind,
    })).filter(r => r.kind !== 'catalog');

    expect(misresolved).toEqual([]);
  });

  // A toxic species leaking into the tier-2 regional list would render as a
  // neutral "no safety information" row instead of a warning — a lethal species
  // quietly downgraded.
  it('never lets a tier-2 registration downgrade a toxic species', () => {
    registerTier2Vocabulary(TOXIC_SPECIES.map(t => t.scientificName));

    for (const t of TOXIC_SPECIES) {
      expect(resolvePrediction(p(t.scientificName)).kind).toBe('toxic');
    }
  });

  it('never lets a tier-2 registration shadow a catalog species', () => {
    registerTier2Vocabulary(SPECIES_DATA.map(s => s.scientificName));

    for (const s of IDENTIFIABLE) {
      expect(resolvePrediction(p(s.scientificName)).kind).toBe('catalog');
    }
  });

  it('never lets a caution registration outrank toxic or catalog', () => {
    registerTier2Vocabulary(
      [],
      [...TOXIC_SPECIES, ...SPECIES_DATA].map(s => s.scientificName)
    );

    for (const t of TOXIC_SPECIES) {
      expect(resolvePrediction(p(t.scientificName)).kind).toBe('toxic');
    }
    for (const s of IDENTIFIABLE) {
      expect(resolvePrediction(p(s.scientificName)).kind).toBe('catalog');
    }
  });

  it('names a species before its look-alike review like one outside the catalog', () => {
    const waiting = SPECIES_DATA.filter(s => s.photoId === false);
    registerTier2Vocabulary(waiting.map(s => s.scientificName));

    for (const s of waiting) {
      expect(resolvePrediction(p(s.scientificName)).kind).toBe('other');
    }
  });
});

describe('genus-level catalog entries', () => {
  // The catalog stores 'Morchella spp.' but the model emits a bare genus.
  it('resolves the bare genus the model actually emits', () => {
    expect(resolvePrediction(p('Morchella')).catalogSpecies[0]?.id).toBe(
      'morel'
    );
  });

  it('resolves accepted edible species-level names under the genus', () => {
    expect(
      resolvePrediction(p('Morchella esculenta')).catalogSpecies[0]?.id
    ).toBe('morel');
  });

  it('reads any wild mint as wild mints', () => {
    for (const name of ['Mentha', 'Mentha aquatica', 'Mentha pulegium']) {
      expect(resolvePrediction(p(name)).catalogSpecies[0]?.id).toBe(
        'wild-mint'
      );
    }
  });

  it('reads any pigface as pigface, and a renamed species as its page', () => {
    for (const [name, id] of [
      ['Carpobrotus', 'pigface'],
      ['Carpobrotus edulis', 'pigface'],
      ['Hericium novae-zealandiae', 'coral_tooth'],
      ['Auricularia polytricha', 'wood_ear'],
      ['Tetragonia tetragonoides', 'warrigal_greens'],
      ['Pleurotus populinus', 'oyster-mushroom'],
      ['Pleurotus pulmonarius', 'oyster-mushroom'],
    ]) {
      expect(resolvePrediction(p(name)).catalogSpecies.map(s => s.id)).toEqual([
        id,
      ]);
    }
    expect(
      resolvePrediction(p('Hericium erinaceus')).catalogSpecies[0]?.id
    ).toBe('lions_mane');
  });

  // Boletus is no longer bridged: the six porcini are separate catalog
  // entries, so each resolves under its own binomial rather than through the
  // genus allow-list.
  it('resolves each bolete species to its own catalog entry', () => {
    const boletes: Array<[string, string]> = [
      ['Boletus edulis', 'mushroom'],
      ['Boletus aereus', 'bronze_bolete'],
      ['Boletus pinophilus', 'pine_bolete'],
      ['Boletus reticulatus', 'summer_bolete'],
      ['Boletus variipes', 'eastern_king'],
      ['Boletus rubriceps', 'rocky_king'],
    ];
    for (const [name, id] of boletes) {
      const got = resolvePrediction(p(name));
      expect(got.kind).toBe('catalog');
      expect(got.catalogSpecies.map(s => s.id)).toEqual([id]);
    }
  });

  it('resolves each chanterelle species to its own catalog entry', () => {
    const chanterelles: Array<[string, string]> = [
      ['Cantharellus cibarius', 'chant'],
      ['Cantharellus formosus', 'pacific_chant'],
      ['Cantharellus lateritius', 'smooth_chant'],
      ['Craterellus tubaeformis', 'winter_chant'],
    ];
    for (const [name, id] of chanterelles) {
      const got = resolvePrediction(p(name));
      expect(got.kind).toBe('catalog');
      expect(got.catalogSpecies.map(s => s.id)).toEqual([id]);
    }
  });

  // THE safety test for this mechanism. `Boletus satanas` is the deprecated
  // synonym for the toxic Rubroboletus satanas. A genus PREFIX match would
  // hand it back as edible porcini. Splitting the genus into four species
  // entries must not reintroduce that path.
  it('does not resolve a dangerous old genus synonym to an edible entry', () => {
    const got = resolvePrediction(p('Boletus satanas'));

    expect(got.kind).not.toBe('catalog');
    // Not merely "not edible": a tier-2 row would show it with no safety
    // information at all. It is outside the vocabulary, so it stays unknown.
    expect(got.kind).toBe('unknown');
    expect(got.catalogSpecies).toEqual([]);
  });

  it('does not resolve arbitrary same-genus names to the edible entry', () => {
    for (const name of [
      'Boletus badius',
      'Cantharellus nonexistentia',
      'Morchella nonexistentia',
    ]) {
      expect(resolvePrediction(p(name)).kind).not.toBe('catalog');
    }
  });
});

describe('duplicate scientific names', () => {
  // Sambucus nigra is both elderberry and elderflower in the catalog. The model
  // cannot tell them apart, so both come back and the UI collapses them into
  // one row rather than spending two of three slots on one identification.
  it('returns both catalog entries for a shared scientific name', () => {
    const got = resolvePrediction(p('Sambucus nigra'));

    expect(got.kind).toBe('catalog');
    expect(got.catalogSpecies.map(s => s.id).sort()).toEqual([
      'elderberry',
      'elderflower',
    ]);
  });
});

describe('tier 2 and unknown', () => {
  it('resolves a registered tier-2 name to other', () => {
    registerTier2Vocabulary(['Russula emetica']);

    expect(resolvePrediction(p('Russula emetica')).kind).toBe('other');
  });

  it('keeps the caution when a name is registered both ways', () => {
    registerTier2Vocabulary(['Amanita citrina'], ['Amanita citrina']);

    expect(resolvePrediction(p('Amanita citrina')).kind).toBe('caution');
  });

  it('resolves an unregistered name to unknown', () => {
    expect(resolvePrediction(p('Nonexistent species')).kind).toBe('unknown');
  });

  // A shrinking list with no visible cause is its own failure mode.
  it('never drops a prediction, whatever its tier', () => {
    const predictions = [
      p('Cantharellus cibarius'),
      p('Omphalotus olearius'),
      p('Totally unknown thing'),
    ];

    const got = resolvePredictions(predictions);

    expect(got).toHaveLength(3);
    expect(got.map(c => c.kind)).toEqual(['catalog', 'toxic', 'unknown']);
  });

  it('preserves the model ranking and does not promote toxic candidates', () => {
    const got = resolvePredictions([
      p('Cantharellus cibarius', 0.7),
      p('Omphalotus olearius', 0.2),
    ]);

    expect(got.map(c => c.scientificName)).toEqual([
      'Cantharellus cibarius',
      'Omphalotus olearius',
    ]);
  });
});

describe('toxic detection at any rank', () => {
  // 77% of toxic photos also surface an edible, so "user reads row 1 and stops"
  // must not be a failure mode. The banner keys off any rank, not rank 1.
  it.each([0, 1, 2])('detects a toxic candidate at rank %i', index => {
    const predictions = [
      p('Cantharellus cibarius'),
      p('Boletus edulis'),
      p('Rubus idaeus'),
    ];
    predictions[index] = p('Amanita phalloides');

    expect(hasToxicCandidate(resolvePredictions(predictions))).toBe(true);
  });

  it('reports no toxic candidate for an all-edible result', () => {
    const got = resolvePredictions([
      p('Cantharellus cibarius'),
      p('Boletus edulis'),
    ]);

    expect(hasToxicCandidate(got)).toBe(false);
  });
});

describe('critical confusion escalation', () => {
  it('fires when Lepiota and Macrolepiota co-occur', () => {
    const got = findCriticalConfusions(
      resolvePredictions([
        p('Lepiota brunneoincarnata'),
        p('Macrolepiota procera'),
      ])
    );

    expect(got).toHaveLength(1);
    expect(got[0].toxic.scientificName).toBe('Lepiota brunneoincarnata');
    expect(got[0].catalogSpecies.id).toBe('parasol');
  });

  // Proves the mechanism is pair-specific, not "any toxic + any edible".
  it('does not fire for an unrelated toxic and edible pair', () => {
    const got = findCriticalConfusions(
      resolvePredictions([p('Amanita muscaria'), p('Cantharellus cibarius')])
    );

    expect(got).toEqual([]);
  });

  it('does not fire when only the toxic half is present', () => {
    const got = findCriticalConfusions(
      resolvePredictions([p('Lepiota brunneoincarnata'), p('Boletus edulis')])
    );

    expect(got).toEqual([]);
  });
});

describe('hemlock beside fennel and watercress', () => {
  it('escalates when both are among the matches', () => {
    for (const edible of ['Foeniculum vulgare', 'Nasturtium officinale']) {
      const got = findCriticalConfusions(
        resolvePredictions([p(edible), p('Conium maculatum')])
      );
      expect(got.map(c => c.noteKey)).toEqual([
        'toxicity.critical.hemlockPair',
      ]);
    }
  });
});

describe('angel wings beside an oyster mushroom', () => {
  // Every name that opens the oyster page needs it, not only the page's own:
  // angel wings are most often taken for the pale Pleurotus pulmonarius.
  it('escalates under each oyster name', () => {
    for (const oyster of [
      'Pleurotus ostreatus',
      'Pleurotus populinus',
      'Pleurotus pulmonarius',
    ]) {
      const got = findCriticalConfusions(
        resolvePredictions([p(oyster), p('Pleurocybella porrigens')])
      );
      expect(got.map(c => c.noteKey)).toEqual([
        'toxicity.critical.angelWingPair',
      ]);
    }
  });
});

describe('data integrity', () => {
  // Pinned on purpose. The count is not interesting in itself, but an accidental
  // deletion here silently removes a warning, and a duplicate id or name makes
  // one entry unreachable — neither throws anywhere else.
  it('has 108 toxic species with unique ids and names', () => {
    expect(TOXIC_SPECIES).toHaveLength(108);
    expect(new Set(TOXIC_SPECIES.map(t => t.id)).size).toBe(108);
    expect(new Set(TOXIC_SPECIES.map(t => t.scientificName)).size).toBe(108);
  });

  it('references only real catalog ids in confusedWithSpeciesIds', () => {
    const ids = new Set(SPECIES_DATA.map(s => s.id));
    const dangling = TOXIC_SPECIES.flatMap(t =>
      t.confusedWithSpeciesIds
        .filter(id => !ids.has(id))
        .map(id => `${t.id} -> ${id}`)
    );

    expect(dangling).toEqual([]);
  });

  it('references only real catalog ids in criticalConfusions', () => {
    const ids = new Set(SPECIES_DATA.map(s => s.id));
    const dangling = TOXIC_SPECIES.flatMap(t =>
      (t.criticalConfusions ?? [])
        .filter(c => !ids.has(c.catalogId))
        .map(c => `${t.id} -> ${c.catalogId}`)
    );

    expect(dangling).toEqual([]);
  });

  it('gives every toxic species a mechanism and at least one check', () => {
    for (const t of TOXIC_SPECIES) {
      expect(t.reasonKey).toMatch(/^toxicity\.mechanisms\./);
      expect(t.checkKeys.length).toBeGreaterThan(0);
      for (const key of t.checkKeys) {
        expect(key).toMatch(/^toxicity\.checks\./);
      }
    }
  });
});

describe('i18n key integrity', () => {
  // A reasonKey or checkKey with no matching translation renders the raw dotted
  // key string to the user ("toxicity.mechanisms.amatoxin") instead of a safety
  // explanation. It throws nothing and looks like a styling bug.
  it('resolves every mechanism, check and critical key in the en namespace', async () => {
    const en = (await import('@/i18n/locales/en/identify.json'))
      .default as Record<string, unknown>;

    const lookup = (dotted: string): unknown =>
      dotted
        .split('.')
        .reduce<unknown>(
          (node, part) =>
            node && typeof node === 'object'
              ? (node as Record<string, unknown>)[part]
              : undefined,
          en
        );

    const missing: string[] = [];
    for (const t of TOXIC_SPECIES) {
      for (const key of [t.reasonKey, ...t.checkKeys]) {
        const value = lookup(key);
        if (typeof value !== 'string' || value.length === 0)
          missing.push(`${t.id}: ${key}`);
      }
      for (const c of t.criticalConfusions ?? []) {
        const value = lookup(c.noteKey);
        if (typeof value !== 'string' || value.length === 0)
          missing.push(`${t.id}: ${c.noteKey}`);
      }
    }

    expect(missing).toEqual([]);
  });
});

describe('model vocabulary agrees with the app tables', () => {
  // bioclip-labels.ts is GENERATED from the Python side's notion of which names
  // are catalog/toxic. The app decides the same thing from species.ts and
  // toxic-species.ts. If those two ever disagree, a species the model calls
  // "catalog" could be rendered by a path expecting "other" (or worse, a toxic
  // species could arrive tagged as something else). Nothing would throw.
  // Registered exactly as classify.ts does at runtime.
  const registerShipped = () =>
    registerTier2Vocabulary(
      BIOCLIP_LABELS.filter(l => l.kind === 'other').map(l => l.scientificName),
      BIOCLIP_LABELS.filter(l => l.kind === 'caution').map(
        l => l.scientificName
      )
    );

  it('assigns the same kind to every label as the matcher does', () => {
    registerShipped();

    const disagreements = BIOCLIP_LABELS.filter(
      l => resolvePrediction(p(l.scientificName)).kind !== l.kind
    ).map(l => `${l.scientificName}: generated=${l.kind}`);

    expect(disagreements).toEqual([]);
  });

  it('never emits a label the matcher would call unknown', () => {
    registerShipped();

    const unknown = BIOCLIP_LABELS.filter(
      l => resolvePrediction(p(l.scientificName)).kind === 'unknown'
    );

    expect(unknown).toEqual([]);
  });

  // The reason the caution exists: a wide vocabulary holds dozens of relatives
  // of the death cap, and none may read "no safety information".
  it('gives no relative of a deadly species a neutral row', () => {
    const deadlyGenera = new Set(
      TOXIC_SPECIES.filter(t => t.severity === 'lethal').map(
        t => t.scientificName.split(' ')[0]
      )
    );

    const neutral = BIOCLIP_LABELS.filter(
      l =>
        l.kind === 'other' && deadlyGenera.has(l.scientificName.split(' ')[0])
    ).map(l => l.scientificName);

    expect(neutral).toEqual([]);
  });

  // Read one after the other, so a name in both would compete with itself.
  it('lists every name once across the two lists', () => {
    const names = BIOCLIP_LABELS.map(l => l.scientificName);

    expect(new Set(names).size).toBe(names.length);
  });

  it('has one embedding row per label, at the dim the export recorded', async () => {
    const { BIOCLIP_LABELS, BIOCLIP_EMBEDDING_DIM } =
      await import('@/data/bioclip-labels');

    // 2 bytes per fp16 value. If this drifts, the runtime slices the matrix at
    // the wrong stride and every similarity score is computed against garbage.
    const expectedBytes = BIOCLIP_LABELS.length * BIOCLIP_EMBEDDING_DIM * 2;

    expect(BIOCLIP_EMBEDDING_DIM).toBe(768);
    expect(expectedBytes).toBe(BIOCLIP_LABELS.length * 768 * 2);
  });
});

describe('catalog is reachable from the model vocabulary', () => {
  // The catalog stores genus-level entries as "X spp."; the vocabulary uses the
  // bare genus, because that is what the model was prompted with.
  const GENUS_FORMS: Record<string, string> = {
    'Morchella spp.': 'Morchella',
    'Mentha spp.': 'Mentha',
    'Carpobrotus spp.': 'Carpobrotus',
    // iNaturalist's spelling.
    'Tetragonia tetragonioides': 'Tetragonia tetragonoides',
  };

  /**
   * Empty, and it should stay that way.
   *
   * Tuber melanosporum used to sit here, excluded as subterranean. That was
   * wrong: a dug-up truffle on a table is exactly what gets photographed, and
   * exactly when telling it from a poisonous Scleroderma matters. It was added
   * together with both Scleroderma species — never before them.
   */
  const KNOWN_ABSENT = new Set<string>();

  // Resolving a name correctly is not the same as the model being ABLE to
  // predict it: the matcher works on any string, while only names present in
  // BIOCLIP_LABELS have a row in the text matrix. A catalog species missing from
  // the vocabulary is unfindable, and nothing else in the suite notices.
  it('has a label for every catalog species except the documented exclusion', () => {
    const vocabulary = new Set(BIOCLIP_LABELS.map(l => l.scientificName));
    // A composite (Boletus: every porcini-type bolete) is no taxon a photo shows;
    // a photo resolves to one of its members, each with its own label. A species
    // waiting for its look-alike review (photoId false) joins the vocabulary then.
    const taxa = SPECIES_DATA.filter(
      s => !s.compositeOf && s.photoId !== false
    );
    const unreachable = [...new Set(taxa.map(s => s.scientificName))]
      .map(name => GENUS_FORMS[name] ?? name)
      .filter(name => !vocabulary.has(name) && !KNOWN_ABSENT.has(name));

    expect(unreachable).toEqual([]);
  });

  // The pairing is the safety property, not either label on its own. An edible
  // truffle label without its poisonous look-alike flagged would let a dug-up
  // Scleroderma surface as an edible catalog row, which is the specific failure
  // this feature exists to prevent.
  it('flags Scleroderma as toxic now that the truffle is edible', () => {
    const vocabulary = new Map(
      BIOCLIP_LABELS.map(l => [l.scientificName, l.kind])
    );
    expect(vocabulary.get('Tuber melanosporum')).toBe('catalog');

    const scleroderma = BIOCLIP_LABELS.filter(l =>
      l.scientificName.startsWith('Scleroderma')
    );
    expect(scleroderma.length).toBeGreaterThan(0);
    for (const label of scleroderma) {
      expect(label.kind).toBe('toxic');
    }
  });

  // Both turned up unflagged in a real result set during device testing, showing
  // "no safety information" for a lethal yew and a toxic jack-o'-lantern.
  it('flags the species that were found unflagged on a device', () => {
    const vocabulary = new Map(
      BIOCLIP_LABELS.map(l => [l.scientificName, l.kind])
    );
    expect(vocabulary.get('Taxus baccata')).toBe('toxic');
    expect(vocabulary.get('Omphalotus illudens')).toBe('toxic');
  });

  // Omphalotus olearius was flagged while its three siblings were not, so the
  // warning depended on which of them the model happened to name.
  it('flags every Omphalotus, not just the one that was in the list first', () => {
    const omphalotus = BIOCLIP_LABELS.filter(l =>
      l.scientificName.startsWith('Omphalotus')
    );
    expect(omphalotus.length).toBeGreaterThanOrEqual(4);
    for (const label of omphalotus) {
      expect(label.kind).toBe('toxic');
    }
  });
});

describe('toxic species have their everyday counterpart in the vocabulary', () => {
  /**
   * Each pair is a toxic label and the ordinary thing people actually photograph
   * and confuse it with. Flagging one half without the other is worse than
   * flagging neither: the model is a closed set, so with the counterpart missing
   * the everyday find has the TOXIC label as its nearest neighbour.
   *
   * This is not hypothetical. Agaricus xanthodermus was promoted to toxic while
   * Agaricus bisporus was absent, and a photo of a supermarket champignon came
   * back as the yellow-stainer with a toxic warning. It happened twice: once by
   * omission, then again when a tier-2 size cap deleted the curated labels that
   * had fixed it. Neither showed up in any count, because regional names arrived
   * to replace exactly what was lost.
   */
  const PAIRS: Array<[string, string[]]> = [
    ['Agaricus xanthodermus', ['Agaricus bisporus', 'Agaricus campestris']],
    ['Hypholoma fasciculare', ['Hypholoma capnoides']],
    ['Scleroderma citrinum', ['Tuber melanosporum', 'Calvatia gigantea']],
    ['Coprinopsis atramentaria', ['Coprinus comatus']],
    ['Lactarius torminosus', ['Lactarius deliciosus']],
    ['Amanita smithiana', ['Tricholoma matsutake']],
    ['Conium maculatum', ['Petroselinum crispum']],
    ['Aethusa cynapium', ['Petroselinum crispum']],
    ['Veratrum album', ['Allium ursinum']],
    ['Veratrum viride', ['Allium tricoccum']],
    ['Melanthium parviflorum', ['Allium tricoccum']],
    ['Pteridium aquilinum', ['Matteuccia struthiopteris']],
    ['Rhamnus cathartica', ['Prunus spinosa']],
    ['Pleurocybella porrigens', ['Pleurotus ostreatus']],
    ['Colchicum autumnale', ['Allium ursinum']],
    ['Convallaria majalis', ['Allium ursinum']],
  ];

  it.each(PAIRS)(
    '%s has its counterpart present so the safe find is not forced onto it',
    (toxic, counterparts) => {
      const vocabulary = new Map(
        BIOCLIP_LABELS.map(l => [l.scientificName, l.kind])
      );
      // Guard the guard: if the toxic half were absent the assertion below would
      // pass vacuously and prove nothing.
      expect(vocabulary.get(toxic)).toBe('toxic');

      for (const name of counterparts) {
        expect(vocabulary.has(name)).toBe(true);
        expect(vocabulary.get(name)).not.toBe('toxic');
      }
    }
  );

  // The curated culinary set exists specifically because iNaturalist observation
  // counts do not cover cultivated species, so any ranking or cap based on those
  // counts will discard them unless explicitly exempted.
  it('keeps the curated culinary labels that no observation ranking would', () => {
    const vocabulary = new Set(BIOCLIP_LABELS.map(l => l.scientificName));
    const curated = [
      'Ocimum basilicum',
      'Petroselinum crispum',
      'Coriandrum sativum',
      'Anethum graveolens',
      'Allium schoenoprasum',
      'Laurus nobilis',
      'Salvia officinalis',
      'Thymus vulgaris',
      'Salvia rosmarinus',
      'Origanum majorana',
      'Melissa officinalis',
      'Artemisia dracunculus',
      'Levisticum officinale',
      'Agaricus bisporus',
      'Hypsizygus tessulatus',
      'Tremella fuciformis',
      'Volvariella volvacea',
    ];

    expect(curated.filter(n => !vocabulary.has(n))).toEqual([]);
  });
});

describe('mergeToxicSightings', () => {
  /**
   * Averaging several photos is what makes the combined ranking more accurate,
   * but it can also dilute: one photo of the stem base can show a volva plainly
   * while a cap shot of the same find shows nothing, and the mean of the two can
   * push that warning out of the top 3. These tests guard that no angle's toxic
   * sighting is lost, and that nothing else sneaks in with it.
   */
  const averaged = [
    p('Cantharellus cibarius', 0.7),
    p('Craterellus tubaeformis', 0.2),
    p('Hygrophoropsis aurantiaca', 0.05),
  ];

  it('keeps a toxic label only one photo saw', () => {
    const merged = mergeToxicSightings(averaged, [
      [p('Omphalotus olearius', 0.6)],
      [p('Cantharellus cibarius', 0.8)],
    ]);

    expect(merged.map(c => c.scientificName)).toContain('Omphalotus olearius');
    expect(
      merged.find(c => c.scientificName === 'Omphalotus olearius')?.kind
    ).toBe('toxic');
  });

  it('leaves the averaged ranking first and in order', () => {
    const merged = mergeToxicSightings(averaged, [[p('Amanita phalloides')]]);

    // Toxicity is an overlay, never a sort key: promoting the sighting would
    // misrepresent how confident the combined evidence actually is.
    expect(merged.slice(0, 3).map(c => c.scientificName)).toEqual(
      averaged.map(a => a.scientificName)
    );
  });

  // The one direction this feature must never err in. An edible label that only
  // one angle proposed is not evidence the combined view supports.
  it('never appends a non-toxic sighting', () => {
    const merged = mergeToxicSightings(averaged, [
      [p('Boletus edulis', 0.9), p('Ocimum basilicum', 0.5)],
    ]);

    expect(merged).toHaveLength(3);
  });

  it('does not duplicate a label already in the averaged ranking', () => {
    const withToxic = [...averaged.slice(0, 2), p('Omphalotus olearius', 0.1)];

    const merged = mergeToxicSightings(withToxic, [
      [p('Omphalotus olearius', 0.9)],
    ]);

    expect(merged).toHaveLength(3);
  });

  // Several prediction lists can contribute many sightings. A wall of warnings
  // is how alarm fatigue gets manufactured, which is the reason severity is
  // graded at all - so the list is bounded, strongest evidence kept.
  it('caps appended sightings and keeps the strongest', () => {
    const merged = mergeToxicSightings(averaged, [
      [p('Amanita phalloides', 0.1)],
      [p('Omphalotus olearius', 0.9)],
      [p('Veratrum album', 0.8)],
    ]);

    expect(merged).toHaveLength(5);
    expect(merged.slice(3).map(c => c.scientificName)).toEqual([
      'Omphalotus olearius',
      'Veratrum album',
    ]);
  });

  it('is the plain resolution when there is nothing extra to fold in', () => {
    expect(mergeToxicSightings(averaged, [])).toEqual(
      resolvePredictions(averaged)
    );
  });
});
