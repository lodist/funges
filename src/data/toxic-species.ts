import type { Species } from './species';

/**
 * Toxic look-alikes for the edible catalog in `species.ts`.
 *
 * Deliberately a SEPARATE table from SPECIES_DATA. These species must be
 * predictable and flaggable in photo-identification results, but must never
 * appear in the species browser, recipes, or the map. Nothing in
 * `useSpeciesData()` reads this file.
 *
 * The 22 entries are the toxic label set the BioCLIP spike measured its
 * false-edible gate against — see
 * funges-lab/superpowers/specs/2026-07-25-bioclip2-spike-results.md
 */

/**
 * `inedible` is a real and necessary tier, not padding. Tylopilus felleus is
 * merely too bitter to eat; labelling it identically to Amanita phalloides
 * ("may be fatal") produces alarm fatigue that erodes trust in the warnings
 * that are genuinely life-threatening.
 */
export type ToxicSeverity = 'lethal' | 'toxic' | 'inedible';

export interface ToxicSpecies {
  id: string;
  /**
   * EXACT iNaturalist accepted name — this string is matched character-for-character
   * against model output. Two of these look like typos and are not:
   * `Inosperma erubescens` (iNat moved it out of Inocybe) and
   * `Atropa bella-donna` (hyphenated). "Correcting" either one silently removes
   * a deadly species from the warning system. Both already failed once during
   * the spike for exactly this reason.
   */
  scientificName: string;
  /** Used only for emoji/icon lookup, never for edibility logic. */
  category: Species['category'];
  severity: ToxicSeverity;
  /** → identify.json `toxicity.mechanisms.*` */
  reasonKey: string;
  /** → identify.json `toxicity.checks.*` — the features that distinguish it. */
  checkKeys: string[];
  /**
   * DISPLAY COPY ONLY. Drives "commonly mistaken for X" text. Never used to
   * decide whether something is toxic — that is a scientificName lookup. Kept
   * separate so a wrong hint here can only produce slightly-off copy, never a
   * toxic species presented as safe.
   */
  confusedWithSpeciesIds: string[];
  /**
   * Checks for one catalog species where `checkKeys` (written for another) would
   * mislead: the jack-o'-lantern's gills-not-ridges check is about chanterelles,
   * and oysters have true gills too. A species' page shows these instead; the
   * note of a critical confusion where it says it best.
   */
  checksFor?: Partial<Record<string, string[]>>;
  /**
   * Confusions dangerous enough to warrant their own escalated warning when
   * both species appear in the same result set. Data-driven so adding a pair
   * later is a data change, not a code change.
   */
  criticalConfusions?: { catalogId: string; noteKey: string }[];
}

// An earthball is told from a truffle by its skin and veins, from a puffball by
// cutting it open: each sheet shows its own check.
const SCLERODERMA_CHECKS = {
  truffle_b: ['toxicity.checks.interiorPattern'],
  giant_puffball: ['toxicity.checks.puffballInterior'],
};

// A Psilocybe drops a purple-brown print; the deadly lawn and pasture
// look-alikes drop a rusty one, and only some carry a ring.
const PSILOCYBE_CHECKS = [
  'toxicity.checks.purpleSporePrint',
  'toxicity.checks.ringAndStem',
];

// The catalog's porcini and chanterelle siblings, shared by every look-alike
// that is mistaken for any of them. Add a new sibling here once, not per entry.
const BOLETE_IDS = [
  'mushroom',
  'bronze_bolete',
  'pine_bolete',
  'summer_bolete',
  'eastern_king',
  'rocky_king',
  'bay_bolete',
];
const CHANTERELLE_IDS = [
  'chant',
  'pacific_chant',
  'smooth_chant',
  'winter_chant',
];

export const TOXIC_SPECIES: ToxicSpecies[] = [
  // --- confused with chanterelle / oyster mushroom ---
  {
    id: 'omphalotus-olearius',
    scientificName: 'Omphalotus olearius',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.gillAttachment',
      'toxicity.checks.gillVsRidges',
    ],
    confusedWithSpeciesIds: [
      ...CHANTERELLE_IDS,
      'oyster-mushroom',
      'chicken-of-the-woods',
    ],
    checksFor: {
      'oyster-mushroom': ['toxicity.checks.jackOLantern'],
      'chicken-of-the-woods': ['toxicity.checks.jackOLanternChicken'],
    },
  },
  {
    id: 'hygrophoropsis-aurantiaca',
    scientificName: 'Hygrophoropsis aurantiaca',
    category: 'mushroom',
    severity: 'inedible',
    reasonKey: 'toxicity.mechanisms.poorEdibility',
    checkKeys: ['toxicity.checks.gillVsRidges'],
    confusedWithSpeciesIds: CHANTERELLE_IDS,
  },

  // --- confused with parasol mushroom ---
  {
    id: 'chlorophyllum-molybdites',
    scientificName: 'Chlorophyllum molybdites',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.sporePrint', 'toxicity.checks.ringAndStem'],
    // Golden Caps come up in the same Gulf Coast pastures (Allen and Merlin 1991).
    confusedWithSpeciesIds: ['parasol', 'shaggy_mane', 'golden_cap'],
    checksFor: { golden_cap: ['toxicity.checks.purpleSporePrint'] },
  },
  {
    id: 'lepiota-brunneoincarnata',
    scientificName: 'Lepiota brunneoincarnata',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: ['toxicity.checks.overallSize', 'toxicity.checks.ringAndStem'],
    confusedWithSpeciesIds: ['parasol'],
    checksFor: { parasol: ['toxicity.critical.lepiotaMacrolepiota'] },
    // The spike measured this pair at 13% top-1 confusion — 4x any other, and
    // one side of it is lethal. This is the single most dangerous confusion the
    // evaluation found.
    criticalConfusions: [
      {
        catalogId: 'parasol',
        noteKey: 'toxicity.critical.lepiotaMacrolepiota',
      },
    ],
  },

  // --- confused with St George's mushroom ---
  {
    id: 'inosperma-erubescens',
    scientificName: 'Inosperma erubescens',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.muscarine',
    checkKeys: [
      'toxicity.checks.fleshReddening',
      'toxicity.checks.smellCompare',
    ],
    confusedWithSpeciesIds: ['st_george'],
  },
  {
    id: 'entoloma-sinuatum',
    scientificName: 'Entoloma sinuatum',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.sporePrint', 'toxicity.checks.smellCompare'],
    confusedWithSpeciesIds: ['st_george'],
  },

  // --- confused with morels ---
  {
    id: 'gyromitra-esculenta',
    scientificName: 'Gyromitra esculenta',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.gyromitrin',
    checkKeys: ['toxicity.checks.capStructure', 'toxicity.checks.hollowStem'],
    confusedWithSpeciesIds: ['morel'],
  },
  {
    id: 'verpa-bohemica',
    scientificName: 'Verpa bohemica',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.capAttachment', 'toxicity.checks.hollowStem'],
    confusedWithSpeciesIds: ['morel'],
  },

  // --- confused with boletes / porcini ---
  {
    id: 'rubroboletus-satanas',
    scientificName: 'Rubroboletus satanas',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.poreColour', 'toxicity.checks.fleshBruising'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  {
    id: 'tylopilus-felleus',
    scientificName: 'Tylopilus felleus',
    category: 'mushroom',
    severity: 'inedible',
    reasonKey: 'toxicity.mechanisms.bitter',
    checkKeys: ['toxicity.checks.poreColour', 'toxicity.checks.stemNetwork'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },

  // --- unconditionally dangerous fungi, no specific catalog pairing ---
  {
    id: 'amanita-phalloides',
    scientificName: 'Amanita phalloides',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: ['toxicity.checks.volva', 'toxicity.checks.gillColour'],
    confusedWithSpeciesIds: ['giant_puffball'],
    checksFor: { giant_puffball: ['toxicity.critical.puffballPair'] },
    criticalConfusions: [
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
  {
    id: 'amanita-virosa',
    scientificName: 'Amanita virosa',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: ['toxicity.checks.volva', 'toxicity.checks.gillColour'],
    confusedWithSpeciesIds: ['giant_puffball', 'matsutake'],
    checksFor: {
      giant_puffball: ['toxicity.critical.puffballPair'],
      // A matsutake has white gills, a white print and a ring too.
      matsutake: ['toxicity.checks.volva'],
    },
    criticalConfusions: [
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
  {
    id: 'amanita-muscaria',
    scientificName: 'Amanita muscaria',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.isoxazole',
    checkKeys: ['toxicity.checks.volva', 'toxicity.checks.capWarts'],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'galerina-marginata',
    scientificName: 'Galerina marginata',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: ['toxicity.checks.sporePrint', 'toxicity.checks.ringAndStem'],
    confusedWithSpeciesIds: ['shiitake', 'liberty_cap', 'golden_cap'],
    checksFor: { liberty_cap: PSILOCYBE_CHECKS, golden_cap: PSILOCYBE_CHECKS },
  },
  {
    id: 'cortinarius-rubellus',
    scientificName: 'Cortinarius rubellus',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.orellanine',
    checkKeys: ['toxicity.checks.cortina', 'toxicity.checks.sporePrint'],
    confusedWithSpeciesIds: ['winter_chant'],
  },

  // --- confused with wild garlic: the deadliest plant confusions here ---
  {
    id: 'colchicum-autumnale',
    scientificName: 'Colchicum autumnale',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.colchicine',
    checkKeys: ['toxicity.checks.smell', 'toxicity.checks.leafArrangement'],
    confusedWithSpeciesIds: ['garlic', 'ramps'],
    checksFor: { ramps: ['toxicity.critical.rampsPair'] },
    criticalConfusions: [
      { catalogId: 'ramps', noteKey: 'toxicity.critical.rampsPair' },
    ],
  },
  {
    id: 'convallaria-majalis',
    scientificName: 'Convallaria majalis',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.cardiacGlycoside',
    checkKeys: ['toxicity.checks.smell', 'toxicity.checks.leafArrangement'],
    confusedWithSpeciesIds: ['garlic', 'ramps', 'lingonb'],
    checksFor: {
      lingonb: ['toxicity.checks.plantHabit'],
      ramps: ['toxicity.critical.rampsPair'],
    },
    criticalConfusions: [
      { catalogId: 'ramps', noteKey: 'toxicity.critical.rampsPair' },
    ],
  },
  {
    id: 'arum-maculatum',
    scientificName: 'Arum maculatum',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.calciumOxalate',
    checkKeys: ['toxicity.checks.smell', 'toxicity.checks.leafShape'],
    confusedWithSpeciesIds: ['garlic', 'violets', 'sorrel'],
    checksFor: {
      violets: ['toxicity.checks.arumLeaf'],
      sorrel: ['toxicity.checks.arumLeaf'],
    },
  },

  // --- confused with masterwort (Apiaceae confusions kill) ---
  {
    id: 'conium-maculatum',
    scientificName: 'Conium maculatum',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.coniine',
    checkKeys: [
      'toxicity.checks.stemMarkings',
      'toxicity.checks.smellCompare',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: [
      'masterwort',
      'elderflower',
      'wild_fennel',
      'watercress',
    ],
    checksFor: {
      wild_fennel: [
        'toxicity.checks.hemlockFennel',
        'toxicity.critical.hemlockPair',
      ],
      watercress: [
        'toxicity.checks.hemlockWatercress',
        'toxicity.critical.hemlockPair',
      ],
    },
    criticalConfusions: [
      { catalogId: 'wild_fennel', noteKey: 'toxicity.critical.hemlockPair' },
      { catalogId: 'watercress', noteKey: 'toxicity.critical.hemlockPair' },
    ],
  },
  {
    id: 'aethusa-cynapium',
    scientificName: 'Aethusa cynapium',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.coniine',
    checkKeys: ['toxicity.checks.stemMarkings', 'toxicity.checks.smellCompare'],
    confusedWithSpeciesIds: ['masterwort'],
  },

  // --- confused with berries ---
  {
    id: 'atropa-bella-donna',
    scientificName: 'Atropa bella-donna',
    category: 'berry',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.tropane',
    checkKeys: [
      'toxicity.checks.berryArrangement',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: ['blueberry', 'lingonb', 'sloes'],
  },
  {
    id: 'sambucus-ebulus',
    scientificName: 'Sambucus ebulus',
    category: 'berry',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.plantHabit',
      'toxicity.checks.berryArrangement',
    ],
    confusedWithSpeciesIds: ['elderberry', 'elderflower'],
  },

  // --- promoted from tier 2 (2026-07): all 13 were in the model vocabulary
  // already, showing as "not in this app's catalog - no safety information".
  // Two of them turned up in a real result set during device testing with no
  // warning attached: Taxus baccata and Omphalotus illudens. ---

  // The false truffles. Added together with Tuber melanosporum, never after it:
  // an edible truffle label without these would let a poisonous find surface as
  // an edible row. The decisive check is cutting it open - a truffle is marbled
  // with pale veins, a Scleroderma is a solid dark mass.
  {
    id: 'scleroderma-citrinum',
    scientificName: 'Scleroderma citrinum',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.interiorPattern',
      'toxicity.checks.puffballInterior',
    ],
    confusedWithSpeciesIds: ['truffle_b', 'giant_puffball'],
    checksFor: SCLERODERMA_CHECKS,
    criticalConfusions: [
      { catalogId: 'truffle_b', noteKey: 'toxicity.critical.trufflePair' },
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
  {
    id: 'scleroderma-polyrhizum',
    scientificName: 'Scleroderma polyrhizum',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.interiorPattern',
      'toxicity.checks.puffballInterior',
    ],
    confusedWithSpeciesIds: ['truffle_b', 'giant_puffball'],
    checksFor: SCLERODERMA_CHECKS,
    criticalConfusions: [
      { catalogId: 'truffle_b', noteKey: 'toxicity.critical.trufflePair' },
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },

  // Yew. The seed inside the red aril is the lethal part, which is why "it
  // looked like a berry" is not a defence.
  {
    id: 'taxus-baccata',
    scientificName: 'Taxus baccata',
    category: 'berry',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.taxine',
    checkKeys: [
      'toxicity.checks.berryArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: ['lingonb'],
  },

  // Brown roll-rim. Eaten for decades in parts of Europe before the mechanism
  // was understood: poisoning is an immune reaction that builds over repeated
  // meals, so "I have always eaten it" is exactly the wrong reassurance.
  {
    id: 'paxillus-involutus',
    scientificName: 'Paxillus involutus',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.immuneHaemolysis',
    checkKeys: [
      'toxicity.checks.capMargin',
      'toxicity.checks.gillAttachment',
      'toxicity.checks.fleshBruising',
    ],
    confusedWithSpeciesIds: [],
  },

  // Foxglove. The rosette leaves are the risk, not the flowers.
  {
    id: 'digitalis-purpurea',
    scientificName: 'Digitalis purpurea',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.cardiacGlycoside',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: ['plantain'],
    checksFor: { plantain: ['toxicity.checks.plantainVeins'] },
  },

  {
    id: 'amanita-pantherina',
    scientificName: 'Amanita pantherina',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.isoxazole',
    checkKeys: [
      'toxicity.checks.volva',
      'toxicity.checks.capWarts',
      'toxicity.checks.ringAndStem',
    ],
    confusedWithSpeciesIds: ['parasol'],
  },

  // Jack-o-lanterns. O. olearius was already flagged; these three were not,
  // which made the warning depend on which species the model happened to name.
  {
    id: 'omphalotus-illudens',
    scientificName: 'Omphalotus illudens',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.gillVsRidges',
      'toxicity.checks.gillAttachment',
    ],
    confusedWithSpeciesIds: [
      ...CHANTERELLE_IDS,
      'oyster-mushroom',
      'chicken-of-the-woods',
    ],
    checksFor: {
      'oyster-mushroom': ['toxicity.checks.jackOLantern'],
      'chicken-of-the-woods': ['toxicity.checks.jackOLanternChicken'],
    },
  },
  {
    id: 'omphalotus-olivascens',
    scientificName: 'Omphalotus olivascens',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.gillVsRidges',
      'toxicity.checks.gillAttachment',
    ],
    confusedWithSpeciesIds: [
      ...CHANTERELLE_IDS,
      'oyster-mushroom',
      'chicken-of-the-woods',
    ],
    checksFor: {
      'oyster-mushroom': ['toxicity.checks.jackOLantern'],
      'chicken-of-the-woods': ['toxicity.checks.jackOLanternChicken'],
    },
  },
  {
    id: 'omphalotus-subilludens',
    scientificName: 'Omphalotus subilludens',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.gillVsRidges',
      'toxicity.checks.gillAttachment',
    ],
    confusedWithSpeciesIds: [...CHANTERELLE_IDS, 'oyster-mushroom'],
    checksFor: { 'oyster-mushroom': ['toxicity.checks.jackOLantern'] },
  },

  // Yellow-stainer. Bruises chrome yellow at the stem base and smells of ink or
  // carbolic - the two checks that separate it from an edible field mushroom.
  {
    id: 'agaricus-xanthodermus',
    scientificName: 'Agaricus xanthodermus',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.fleshBruising',
      'toxicity.checks.smellCompare',
      'toxicity.checks.ringAndStem',
    ],
    confusedWithSpeciesIds: [],
  },

  // Sulphur tuft. One of the most common toxic mushrooms in Europe, in dense
  // clusters on stumps where people look for edible clustered species.
  {
    id: 'hypholoma-fasciculare',
    scientificName: 'Hypholoma fasciculare',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.sulphurTuft', 'toxicity.checks.sporePrint'],
    confusedWithSpeciesIds: ['oyster-mushroom'],
  },

  {
    id: 'daphne-mezereum',
    scientificName: 'Daphne mezereum',
    category: 'berry',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.berryArrangement',
      'toxicity.checks.leafArrangement',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: ['lingonb'],
  },

  // Herb paris. A single dark berry above a whorl of four leaves, in the same
  // damp woodland as bilberry.
  {
    id: 'paris-quadrifolia',
    scientificName: 'Paris quadrifolia',
    category: 'berry',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.berryArrangement',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: ['blueberry'],
  },

  // --- lethal species surfaced by --stage audit-danger when tier 2 grew from
  // 1005 to 4873 (2026-07). All were rendering as "no safety information".
  // Amanita bisporigera is the destroying angel; Pleurocybella porrigens
  // killed foragers in Japan and looks like an oyster mushroom; Veratrum
  // album among ramsons is the classic fatal wild-garlic confusion. ---
  {
    id: 'amanita-bisporigera',
    scientificName: 'Amanita bisporigera',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: [
      'toxicity.checks.volva',
      'toxicity.checks.gillColour',
      'toxicity.checks.ringAndStem',
      'toxicity.checks.sporePrint',
    ],
    confusedWithSpeciesIds: ['giant_puffball', 'matsutake'],
    checksFor: {
      giant_puffball: ['toxicity.critical.puffballPair'],
      matsutake: ['toxicity.checks.volva'],
    },
    criticalConfusions: [
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
  {
    id: 'amanita-ocreata',
    scientificName: 'Amanita ocreata',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: [
      'toxicity.checks.volva',
      'toxicity.checks.gillColour',
      'toxicity.checks.ringAndStem',
      'toxicity.checks.sporePrint',
    ],
    confusedWithSpeciesIds: ['giant_puffball', 'matsutake'],
    checksFor: {
      giant_puffball: ['toxicity.critical.puffballPair'],
      matsutake: ['toxicity.checks.volva'],
    },
    criticalConfusions: [
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
  {
    id: 'amanita-smithiana',
    scientificName: 'Amanita smithiana',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.nephrotoxic',
    checkKeys: [
      'toxicity.checks.volva',
      'toxicity.checks.ringAndStem',
      'toxicity.checks.capWarts',
    ],
    confusedWithSpeciesIds: ['matsutake'],
    checksFor: { matsutake: ['toxicity.critical.matsutakeSmithiana'] },
    criticalConfusions: [
      {
        catalogId: 'matsutake',
        noteKey: 'toxicity.critical.matsutakeSmithiana',
      },
    ],
  },
  {
    id: 'galerina-badipes',
    scientificName: 'Galerina badipes',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: [
      'toxicity.checks.ringAndStem',
      'toxicity.checks.sporePrint',
      'toxicity.checks.overallSize',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'lepiota-cristata',
    scientificName: 'Lepiota cristata',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: [
      'toxicity.checks.overallSize',
      'toxicity.checks.ringAndStem',
      'toxicity.checks.smellCompare',
    ],
    confusedWithSpeciesIds: ['parasol'],
    checksFor: { parasol: ['toxicity.critical.lepiotaMacrolepiota'] },
  },
  {
    id: 'lepiota-subincarnata',
    scientificName: 'Lepiota subincarnata',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: [
      'toxicity.checks.overallSize',
      'toxicity.checks.ringAndStem',
      'toxicity.checks.sporePrint',
    ],
    confusedWithSpeciesIds: ['parasol'],
    checksFor: { parasol: ['toxicity.critical.lepiotaMacrolepiota'] },
  },
  {
    id: 'pholiotina-rugosa',
    scientificName: 'Pholiotina rugosa',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: [
      'toxicity.checks.overallSize',
      'toxicity.checks.cortina',
      'toxicity.checks.sporePrint',
    ],
    // A lawn and pasture mushroom: it grows where both Psilocybe do.
    confusedWithSpeciesIds: ['liberty_cap', 'golden_cap'],
    checksFor: { liberty_cap: PSILOCYBE_CHECKS, golden_cap: PSILOCYBE_CHECKS },
  },
  {
    id: 'tricholoma-equestre',
    scientificName: 'Tricholoma equestre',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.rhabdomyolysis',
    checkKeys: ['toxicity.checks.gillColour', 'toxicity.checks.smellCompare'],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'pleurocybella-porrigens',
    scientificName: 'Pleurocybella porrigens',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.encephalopathy',
    checkKeys: ['toxicity.checks.angelWing'],
    confusedWithSpeciesIds: ['oyster-mushroom'],
    criticalConfusions: [
      {
        catalogId: 'oyster-mushroom',
        noteKey: 'toxicity.critical.angelWingPair',
      },
    ],
  },
  {
    id: 'aconitum-columbianum',
    scientificName: 'Aconitum columbianum',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.aconitine',
    checkKeys: [
      'toxicity.checks.leafShape',
      'toxicity.checks.leafArrangement',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'cicuta-virosa',
    scientificName: 'Cicuta virosa',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.cicutoxin',
    checkKeys: [
      'toxicity.checks.leafShape',
      'toxicity.checks.hollowStem',
      'toxicity.checks.stemMarkings',
      'toxicity.checks.smellCompare',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: ['masterwort', 'elderflower'],
  },
  {
    id: 'oenanthe-crocata',
    scientificName: 'Oenanthe crocata',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.cicutoxin',
    checkKeys: [
      'toxicity.checks.leafShape',
      'toxicity.checks.hollowStem',
      'toxicity.checks.smellCompare',
    ],
    confusedWithSpeciesIds: ['masterwort'],
  },
  {
    id: 'digitalis-grandiflora',
    scientificName: 'Digitalis grandiflora',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.cardiacGlycoside',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'nerium-oleander',
    scientificName: 'Nerium oleander',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.cardiacGlycoside',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'datura-stramonium',
    scientificName: 'Datura stramonium',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.tropane',
    checkKeys: [
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
      'toxicity.checks.smellCompare',
    ],
    confusedWithSpeciesIds: ['amaranth'],
    checksFor: { amaranth: ['toxicity.checks.thornApple'] },
  },
  {
    id: 'datura-wrightii',
    scientificName: 'Datura wrightii',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.tropane',
    checkKeys: [
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
      'toxicity.checks.smellCompare',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'hyoscyamus-niger',
    scientificName: 'Hyoscyamus niger',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.tropane',
    checkKeys: [
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
      'toxicity.checks.smellCompare',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'ricinus-communis',
    scientificName: 'Ricinus communis',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.ricin',
    checkKeys: [
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
      'toxicity.checks.berryArrangement',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'abrus-precatorius',
    scientificName: 'Abrus precatorius',
    category: 'berry',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.ricin',
    checkKeys: [
      'toxicity.checks.berryArrangement',
      'toxicity.checks.leafArrangement',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'taxus-brevifolia',
    scientificName: 'Taxus brevifolia',
    category: 'berry',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.taxine',
    checkKeys: [
      'toxicity.checks.berryArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: ['lingonb'],
  },
  {
    id: 'laburnum-anagyroides',
    scientificName: 'Laburnum anagyroides',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.cytisine',
    checkKeys: [
      'toxicity.checks.berryArrangement',
      'toxicity.checks.leafArrangement',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'kalmia-latifolia',
    scientificName: 'Kalmia latifolia',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.grayanotoxin',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'rhododendron-ponticum',
    scientificName: 'Rhododendron ponticum',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.grayanotoxin',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'veratrum-album',
    scientificName: 'Veratrum album',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.veratrumAlkaloid',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.smell',
    ],
    confusedWithSpeciesIds: ['garlic'],
    checksFor: { garlic: ['toxicity.critical.veratrumPair'] },
    criticalConfusions: [
      { catalogId: 'garlic', noteKey: 'toxicity.critical.veratrumPair' },
    ],
  },
  {
    id: 'veratrum-viride',
    scientificName: 'Veratrum viride',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.veratrumAlkaloid',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.smell',
    ],
    confusedWithSpeciesIds: ['garlic', 'ramps'],
    checksFor: {
      garlic: ['toxicity.critical.veratrumPair'],
      ramps: ['toxicity.critical.rampsPair'],
    },
    criticalConfusions: [
      { catalogId: 'ramps', noteKey: 'toxicity.critical.rampsPair' },
    ],
  },
  {
    id: 'veratrum-californicum',
    scientificName: 'Veratrum californicum',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.veratrumAlkaloid',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.smell',
    ],
    confusedWithSpeciesIds: ['garlic'],
    checksFor: { garlic: ['toxicity.critical.veratrumPair'] },
  },

  // --- sibling species in wholly-dangerous genera. A test asserting that
  // every Scleroderma is toxic went red when the vocabulary expanded, which
  // is the Omphalotus fault repeating: flag one member, miss the rest, and
  // the warning depends on which one the model names. ---
  {
    id: 'scleroderma-areolatum',
    scientificName: 'Scleroderma areolatum',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.interiorPattern',
      'toxicity.checks.puffballInterior',
    ],
    confusedWithSpeciesIds: ['truffle_b', 'giant_puffball'],
    checksFor: SCLERODERMA_CHECKS,
    criticalConfusions: [
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
  {
    id: 'scleroderma-verrucosum',
    scientificName: 'Scleroderma verrucosum',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.interiorPattern',
      'toxicity.checks.puffballInterior',
    ],
    confusedWithSpeciesIds: ['truffle_b', 'giant_puffball'],
    checksFor: SCLERODERMA_CHECKS,
    criticalConfusions: [
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
  // Same test, same fault, when the kingdom caps brought it in (Oct 2026).
  {
    id: 'scleroderma-cepa',
    scientificName: 'Scleroderma cepa',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.interiorPattern',
      'toxicity.checks.puffballInterior',
    ],
    confusedWithSpeciesIds: ['truffle_b', 'giant_puffball'],
    checksFor: SCLERODERMA_CHECKS,
    criticalConfusions: [
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
  {
    id: 'rubroboletus-rhodoxanthus',
    scientificName: 'Rubroboletus rhodoxanthus',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.poreColour',
      'toxicity.checks.fleshBruising',
      'toxicity.checks.stemNetwork',
    ],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  {
    id: 'kalmia-procumbens',
    scientificName: 'Kalmia procumbens',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.grayanotoxin',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: [],
  },

  // --- promoted from tier 2 (2026-09) with the elder and violet forecasts. All
  // three were in the vocabulary as neutral rows. Pokeweed is the classic
  // elderberry confusion in North America, red elder's berries are poisonous
  // raw, and lesser celandine's leaves are picked for violet leaves in spring. ---
  {
    id: 'phytolacca-americana',
    scientificName: 'Phytolacca americana',
    category: 'berry',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.plantHabit', 'toxicity.checks.stemMarkings'],
    confusedWithSpeciesIds: ['elderberry'],
  },
  {
    id: 'sambucus-racemosa',
    scientificName: 'Sambucus racemosa',
    category: 'berry',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.berryColour',
      'toxicity.checks.berryArrangement',
    ],
    confusedWithSpeciesIds: ['elderberry', 'elderflower'],
  },
  {
    id: 'ficaria-verna',
    scientificName: 'Ficaria verna',
    category: 'flower',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.leafShape', 'toxicity.checks.flowerShape'],
    confusedWithSpeciesIds: ['violets'],
  },

  // --- North American bolete look-alikes (2026-09), added with the US king
  // boletes. None was in the vocabulary, so a photo of one could only surface as
  // a neighbouring label: the three eastern boletes that make people sick, the
  // two bitter Tylopilus that pass for the Eastern King (T. plumbeoviolaceus is
  // as violet as X. separans), and the two western Rubroboletus that grow with
  // porcini on the Pacific coast (R. pulcherrimus has caused a death). ---
  {
    id: 'neoboletus-subvelutipes',
    scientificName: 'Neoboletus subvelutipes',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.poreColour', 'toxicity.checks.fleshBruising'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  {
    id: 'boletus-sensibilis',
    scientificName: 'Boletus sensibilis',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.fleshBruising', 'toxicity.checks.poreColour'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  {
    id: 'boletus-huronensis',
    scientificName: 'Boletus huronensis',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.fleshBruising', 'toxicity.checks.stemNetwork'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  {
    id: 'tylopilus-rubrobrunneus',
    scientificName: 'Tylopilus rubrobrunneus',
    category: 'mushroom',
    severity: 'inedible',
    reasonKey: 'toxicity.mechanisms.bitter',
    checkKeys: ['toxicity.checks.poreColour', 'toxicity.checks.stemNetwork'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  {
    id: 'tylopilus-plumbeoviolaceus',
    scientificName: 'Tylopilus plumbeoviolaceus',
    category: 'mushroom',
    severity: 'inedible',
    reasonKey: 'toxicity.mechanisms.bitter',
    checkKeys: ['toxicity.checks.poreColour', 'toxicity.checks.stemNetwork'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  {
    id: 'rubroboletus-pulcherrimus',
    scientificName: 'Rubroboletus pulcherrimus',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.poreColour', 'toxicity.checks.fleshBruising'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  {
    id: 'rubroboletus-eastwoodiae',
    scientificName: 'Rubroboletus eastwoodiae',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.poreColour', 'toxicity.checks.fleshBruising'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  // --- look-alikes of the step-4 mushrooms (2026-09). Neither was in the
  // vocabulary, so a photo of one could only land on the edible species. ---
  {
    id: 'coprinopsis-atramentaria',
    scientificName: 'Coprinopsis atramentaria',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.coprine',
    checkKeys: ['toxicity.checks.capScales', 'toxicity.checks.ringAndStem'],
    confusedWithSpeciesIds: ['shaggy_mane'],
    checksFor: { shaggy_mane: ['toxicity.critical.inkCapAlcohol'] },
    criticalConfusions: [
      { catalogId: 'shaggy_mane', noteKey: 'toxicity.critical.inkCapAlcohol' },
    ],
  },
  {
    id: 'lactarius-torminosus',
    scientificName: 'Lactarius torminosus',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.latexColour', 'toxicity.checks.capMargin'],
    confusedWithSpeciesIds: ['saffron_milk_cap'],
  },
  // --- look-alikes of the step-4 plants (2026-09). Both were tier-2 names, so
  // a photo of one showed no safety information next to fiddleheads or sloes. ---
  {
    id: 'pteridium-aquilinum',
    scientificName: 'Pteridium aquilinum',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.ptaquiloside',
    checkKeys: ['toxicity.checks.fernStem'],
    confusedWithSpeciesIds: ['fiddleheads'],
    criticalConfusions: [
      {
        catalogId: 'fiddleheads',
        noteKey: 'toxicity.critical.fiddleheadBracken',
      },
    ],
  },
  // Appalachian bunchflower, formerly Veratrum parviflorum. It is the plant that
  // eight people in Georgia and North Carolina ate as ramps in 2020-21.
  {
    id: 'melanthium-parviflorum',
    scientificName: 'Melanthium parviflorum',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.veratrumAlkaloid',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.leafShape',
      'toxicity.checks.smell',
    ],
    confusedWithSpeciesIds: ['ramps'],
    checksFor: { ramps: ['toxicity.critical.rampsPair'] },
    criticalConfusions: [
      { catalogId: 'ramps', noteKey: 'toxicity.critical.rampsPair' },
    ],
  },
  {
    id: 'rhamnus-cathartica',
    scientificName: 'Rhamnus cathartica',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.berryBloom'],
    confusedWithSpeciesIds: ['sloes'],
  },
  // --- look-alikes found writing the species sheets (2026-10) ---
  {
    id: 'turbinellus-floccosus',
    scientificName: 'Turbinellus floccosus',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.scalyVase'],
    confusedWithSpeciesIds: ['pacific_chant', 'chant'],
  },
  {
    id: 'amanita-verna',
    scientificName: 'Amanita verna',
    category: 'mushroom',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.amatoxin',
    checkKeys: ['toxicity.checks.volva', 'toxicity.checks.gillColour'],
    confusedWithSpeciesIds: ['st_george'],
  },
  {
    id: 'chlorophyllum-brunneum',
    scientificName: 'Chlorophyllum brunneum',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.ringAndStem',
      'toxicity.checks.fleshReddening',
    ],
    confusedWithSpeciesIds: ['parasol'],
  },
  {
    id: 'rubroboletus-legaliae',
    scientificName: 'Rubroboletus legaliae',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.poreColour', 'toxicity.checks.fleshBruising'],
    confusedWithSpeciesIds: BOLETE_IDS,
  },
  {
    id: 'leccinum-insigne',
    scientificName: 'Leccinum insigne',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.scaberStem'],
    confusedWithSpeciesIds: ['rocky_king'],
  },
  {
    id: 'aesculus-hippocastanum',
    scientificName: 'Aesculus hippocastanum',
    category: 'nut',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.chestnutHusk'],
    confusedWithSpeciesIds: ['chestnut'],
  },
  {
    id: 'polygonatum-multiflorum',
    scientificName: 'Polygonatum multiflorum',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.leafArrangement',
      'toxicity.checks.plantHabit',
    ],
    confusedWithSpeciesIds: ['garlic', 'blueberry'],
    checksFor: {
      garlic: ['toxicity.checks.leafArrangement'],
      blueberry: ['toxicity.checks.plantHabit'],
    },
  },
  {
    id: 'actaea-rubra',
    scientificName: 'Actaea rubra',
    category: 'berry',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.plantHabit'],
    confusedWithSpeciesIds: ['lingonb', 'huckleberry'],
  },
  {
    id: 'dioscorea-communis',
    scientificName: 'Dioscorea communis',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.calciumOxalate',
    checkKeys: [
      'toxicity.checks.hedgeBerries',
      'toxicity.checks.asparagusShoot',
    ],
    confusedWithSpeciesIds: ['rose_hips', 'asparagus'],
    checksFor: {
      rose_hips: ['toxicity.checks.hedgeBerries'],
      asparagus: ['toxicity.checks.asparagusShoot'],
    },
  },
  {
    id: 'bryonia-cretica',
    scientificName: 'Bryonia cretica',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.hedgeBerries',
      'toxicity.checks.asparagusShoot',
    ],
    confusedWithSpeciesIds: ['rose_hips', 'asparagus'],
    checksFor: {
      rose_hips: ['toxicity.checks.hedgeBerries'],
      asparagus: ['toxicity.checks.asparagusShoot'],
    },
  },
  {
    id: 'solanum-dulcamara',
    scientificName: 'Solanum dulcamara',
    category: 'berry',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.hedgeBerries'],
    confusedWithSpeciesIds: ['rose_hips'],
  },
  {
    id: 'heracleum-mantegazzianum',
    scientificName: 'Heracleum mantegazzianum',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.phototoxic',
    checkKeys: ['toxicity.checks.hogweed'],
    confusedWithSpeciesIds: ['elderflower', 'masterwort'],
  },
  {
    id: 'lysimachia-arvensis',
    scientificName: 'Lysimachia arvensis',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.pimpernel'],
    confusedWithSpeciesIds: ['chickweed'],
  },
  {
    id: 'euphorbia-peplus',
    scientificName: 'Euphorbia peplus',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.spurgeSap'],
    confusedWithSpeciesIds: ['chickweed', 'puha'],
    checksFor: { puha: ['toxicity.checks.puhaSpurge'] },
  },
  {
    id: 'solanum-nigrum',
    scientificName: 'Solanum nigrum',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.nightshadeFlower'],
    confusedWithSpeciesIds: ['amaranth'],
  },
  {
    id: 'chamaeleon-gummifer',
    scientificName: 'Chamaeleon gummifer',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.atractyloside',
    checkKeys: ['toxicity.checks.thistleRosette'],
    confusedWithSpeciesIds: ['artichoke'],
  },

  // --- look-alikes of the Australia and New Zealand species (2026-12) ---
  {
    id: 'omphalotus-nidiformis',
    scientificName: 'Omphalotus nidiformis',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.ghostFungus'],
    confusedWithSpeciesIds: ['oyster-mushroom', 'australian_chanterelle'],
    checksFor: { australian_chanterelle: ['toxicity.checks.gillVsRidges'] },
  },
  {
    id: 'leucojum-aestivum',
    scientificName: 'Leucojum aestivum',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.snowflake'],
    confusedWithSpeciesIds: ['three_cornered_garlic'],
  },
  {
    id: 'ligustrum-lucidum',
    scientificName: 'Ligustrum lucidum',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.privet'],
    confusedWithSpeciesIds: ['lilly_pilly'],
  },
  {
    id: 'solanum-pseudocapsicum',
    scientificName: 'Solanum pseudocapsicum',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.jerusalemCherry'],
    confusedWithSpeciesIds: ['native_raspberry'],
  },
  {
    id: 'corynocarpus-laevigatus',
    scientificName: 'Corynocarpus laevigatus',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.karakin',
    checkKeys: ['toxicity.checks.karaka'],
    confusedWithSpeciesIds: ['kawakawa'],
  },
  // Tutu and the tree nettle are the two native plants known to have killed
  // people in New Zealand (Te Ara).
  {
    id: 'coriaria-arborea',
    scientificName: 'Coriaria arborea',
    category: 'plant',
    severity: 'lethal',
    reasonKey: 'toxicity.mechanisms.tutin',
    checkKeys: ['toxicity.checks.tutu'],
    confusedWithSpeciesIds: [],
  },
  {
    id: 'urtica-ferox',
    scientificName: 'Urtica ferox',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.treeNettle',
    checkKeys: ['toxicity.checks.treeNettle'],
    confusedWithSpeciesIds: ['nettle'],
  },
  {
    id: 'euphorbia-paralias',
    scientificName: 'Euphorbia paralias',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: ['toxicity.checks.seaSpurge'],
    confusedWithSpeciesIds: ['warrigal_greens'],
  },
  {
    id: 'prunus-laurocerasus',
    scientificName: 'Prunus laurocerasus',
    category: 'plant',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.cyanogenic',
    checkKeys: ['toxicity.checks.cherryLaurel'],
    confusedWithSpeciesIds: ['cherry_plum'],
  },
  // New Zealand's two common earthballs.
  {
    id: 'scleroderma-bovista',
    scientificName: 'Scleroderma bovista',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.interiorPattern',
      'toxicity.checks.puffballInterior',
    ],
    confusedWithSpeciesIds: ['truffle_b', 'giant_puffball'],
    checksFor: SCLERODERMA_CHECKS,
    criticalConfusions: [
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
  {
    id: 'scleroderma-macrosporum',
    scientificName: 'Scleroderma macrosporum',
    category: 'mushroom',
    severity: 'toxic',
    reasonKey: 'toxicity.mechanisms.giIrritant',
    checkKeys: [
      'toxicity.checks.interiorPattern',
      'toxicity.checks.puffballInterior',
    ],
    confusedWithSpeciesIds: ['truffle_b', 'giant_puffball'],
    checksFor: SCLERODERMA_CHECKS,
    criticalConfusions: [
      {
        catalogId: 'giant_puffball',
        noteKey: 'toxicity.critical.puffballPair',
      },
    ],
  },
];

/** Exact-match lookup table. Built once; the matcher never scans the array. */
export const TOXIC_BY_SCIENTIFIC_NAME: ReadonlyMap<string, ToxicSpecies> =
  new Map(TOXIC_SPECIES.map(t => [t.scientificName, t]));

export const getToxicByScientificName = (
  name: string
): ToxicSpecies | undefined => TOXIC_BY_SCIENTIFIC_NAME.get(name);
