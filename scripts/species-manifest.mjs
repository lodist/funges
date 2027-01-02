#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const PRETTIER_OPTIONS =
  (await prettier.resolveConfig(fileURLToPath(import.meta.url))) || {};

export const LOCALES = ['en', 'it', 'fr', 'de', 'es', 'pt', 'pl', 'ru'];
export const REGIONS = ['NE', 'SE', 'USE', 'USW', 'ANZ', 'RU'];
const REGION_SUFFIXES = REGIONS.map(region => region.toLowerCase());
// Each region's land-cover map: CORINE (Europe), NLCD (US), and for Australia/New
// Zealand ESA WorldCover with Forests of Australia and LCDB (611-632). Russia, which
// CORINE leaves out, has CORINE's codes made from ESA WorldCover and the Copernicus
// LC100 forest type, so North Europe's lists apply there.
const LAND_COVER_SCHEME = {
  NE: 'CORINE',
  SE: 'CORINE',
  USE: 'NLCD',
  USW: 'NLCD',
  ANZ: 'ANZ',
  RU: 'CORINE',
};
// Each region's host-tree map in _host_classes.json; ANZ has none, so no hosts there.
// Russia's grid holds the EU genus classes, made from IIASA's Russian forest map.
const HOST_MAP = { NE: 'EU', SE: 'EU', USE: 'US', USW: 'US', RU: 'EU' };
// A region scored on another's parameters in backend/generated/species_scoring.json:
// Russia on North Europe's (its finds rank with North Europe's models, funges-lab
// species/2026-12-13-ru-region.md), plus what the file gives it of its own: winter
// limits Europe has no need of. Read by backend/species_registry.py too.
export const SETTINGS_FROM = { RU: 'NE' };
// Single source of truth for which region a coordinate belongs to. Generated into
// src/generated/species-catalog.ts (frontend) and backend/generated/species_registry.json
// (pipeline), so the TS map store and the Python scoring scripts cannot drift apart.
// REGION_BBOX in the map store is a deliberately coarser, separate thing: viewport
// tile-activation boxes, not these boundaries.
const REGION_BOUNDARIES = {
  uswMaxLongitude: -100,
  usMaxLongitude: -25,
  seMaxLatitude: 47,
  // Australia/New Zealand: south of the equator and east of 100° E.
  anzMinLongitude: 100,
  anzMaxLatitude: 0,
  // Russia, Kaliningrad to the antimeridian: no latitude or longitude cut draws its border, so an
  // outline (rings of [lon, lat]) does, in content/species/_region_outlines.json.
  ruOutline: JSON.parse(
    fs.readFileSync(
      fileURLToPath(
        new URL('../content/species/_region_outlines.json', import.meta.url)
      ),
      'utf8'
    )
  ).RU,
};
// The style layer every generated forecast layer is cloned from. Declared, not
// inferred: "the first species layer that happens to exist" would silently spread a
// hand-tuned layer's paint to every species generated after it (mushroom_*, for one,
// is default-visible and a shade more opaque than the canonical layer).
const STYLE_TEMPLATE_SPECIES = 'chant';
// Host-tree classes per map (EU tree genus map, US forest type groups), shared
// with backend/tools/build_host_cover.py.
const HOST_CLASSES = JSON.parse(
  fs.readFileSync(
    fileURLToPath(
      new URL('../content/species/_host_classes.json', import.meta.url)
    ),
    'utf8'
  )
);
const CATEGORIES = new Set(['mushroom', 'plant', 'berry', 'nut', 'flower']);
const ID_RE = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
// Case-sensitive: the scaffold writes TODO in capitals, and /i also rejected the
// Spanish and Portuguese word "todo" (all).
const TODO_RE = /\bTODO\b/;
const OWN_REGION_KEYS = [
  'landCover',
  'landCoverScheme',
  'scoringReferences',
  'scoringSnapshotSha256',
];
// Each forecast species' scoring parameters, per region (id -> region -> parameters).
// Not in the manifests: the file is private, on R2 with the other fitted files
// (backend/r2.py), so check and generate validate it only where it is present.
// `python backend/r2.py sync species_scoring.json` fetches it; PR checks do too.
export const SCORING_FILE = 'backend/generated/species_scoring.json';
const REQUIRED_SCORING_NUMBERS = [
  'optimal_temp',
  'temp_sigma',
  'min_temp',
  'max_temp',
  'optimal_alt',
  'alt_sigma',
  'optimal_humidity',
  'humidity_sigma',
  'optimal_pH',
  'pH_sigma_near',
  'pH_sigma_far',
  'optimal_soil_temp',
  'soil_temp_sigma',
  'min_cumulative_rain',
];

const rel = (...parts) => path.join(...parts);
const json = value => `${JSON.stringify(value, null, 2)}\n`;

function fail(errors, location, message) {
  errors.push(`${location}: ${message}`);
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() && !TODO_RE.test(value);
}

export function loadScoring(root = process.cwd()) {
  const filename = rel(root, SCORING_FILE);
  return fs.existsSync(filename)
    ? JSON.parse(fs.readFileSync(filename, 'utf8'))
    : null;
}

// One species' parameters in one region (`at` = "<id>.<region>").
function validateScoring(errors, at, scoring, region) {
  const bad = message => fail(errors, SCORING_FILE, `${at}${message}`);
  if (!scoring || typeof scoring !== 'object' || !Object.keys(scoring).length)
    return bad(' is missing');
  for (const key of REQUIRED_SCORING_NUMBERS)
    if (!Number.isFinite(scoring[key])) bad(`.${key} must be a number`);
  if (
    Number.isFinite(scoring.min_temp) &&
    Number.isFinite(scoring.max_temp) &&
    scoring.min_temp > scoring.max_temp
  )
    bad('.min_temp must not exceed max_temp');
  if (
    Number.isFinite(scoring.optimal_temp) &&
    Number.isFinite(scoring.min_temp) &&
    Number.isFinite(scoring.max_temp) &&
    (scoring.optimal_temp < scoring.min_temp ||
      scoring.optimal_temp > scoring.max_temp)
  )
    bad('.optimal_temp must be between min_temp and max_temp');
  for (const key of [
    'temp_sigma',
    'alt_sigma',
    'humidity_sigma',
    'pH_sigma_near',
    'pH_sigma_far',
    'soil_temp_sigma',
  ])
    if (Number.isFinite(scoring[key]) && scoring[key] <= 0)
      bad(`.${key} must be greater than zero`);
  if (
    !Array.isArray(scoring.pH_range_near) ||
    scoring.pH_range_near.length !== 2 ||
    scoring.pH_range_near.some(value => !Number.isFinite(value)) ||
    scoring.pH_range_near[0] > scoring.pH_range_near[1]
  )
    bad('.pH_range_near must contain two ordered numbers');
  if (
    Number.isFinite(scoring.min_cumulative_rain) &&
    scoring.min_cumulative_rain < 0
  )
    bad('.min_cumulative_rain must not be negative');
  if (
    !Array.isArray(scoring.season_months) ||
    !scoring.season_months.length ||
    scoring.season_months.some(
      month => !Number.isInteger(month) || month < 1 || month > 12
    )
  )
    bad('.season_months must contain months 1-12');
  if (
    scoring.season_window !== undefined &&
    (!Array.isArray(scoring.season_window) ||
      scoring.season_window.length !== 2 ||
      scoring.season_window.some(
        day =>
          typeof day !== 'string' ||
          !/^\d\d-\d\d$/.test(day) ||
          Number.isNaN(Date.parse(`2021-${day}T00:00:00Z`)) ||
          new Date(`2021-${day}T00:00:00Z`).toISOString().slice(5, 10) !== day
      ))
  )
    bad('.season_window must be two days as "MM-DD"');
  if (
    scoring.pH_gate !== undefined &&
    (!Array.isArray(scoring.pH_gate) ||
      scoring.pH_gate.length !== 2 ||
      !scoring.pH_gate.every(Number.isFinite) ||
      scoring.pH_gate[0] >= scoring.pH_gate[1])
  )
    bad('.pH_gate must be two rising pH values');
  for (const line of ['cold_floor', 'cold_floor_air'])
    if (
      scoring[line] !== undefined &&
      (!Array.isArray(scoring[line]) ||
        scoring[line].length !== 2 ||
        !scoring[line].every(Number.isFinite) ||
        scoring[line][0] >= scoring[line][1])
    )
      bad(`.${line} must be two rising temperatures (°C)`);
  if (
    scoring.climate_gate !== undefined &&
    (typeof scoring.climate_gate !== 'object' ||
      !Object.keys(scoring.climate_gate).length ||
      Object.entries(scoring.climate_gate).some(
        ([name, ends]) =>
          ![
            'summer_tmean',
            'local_summer_tmean',
            'winter_tmean',
            'autumn_rain',
          ].includes(name) ||
          !Array.isArray(ends) ||
          ends.length !== 2 ||
          !ends.every(Number.isFinite) ||
          ends[0] === ends[1]
      ))
  )
    bad(
      '.climate_gate must map summer_tmean, local_summer_tmean, winter_tmean or autumn_rain to two different values (at 0, at 1)'
    );
  if (
    scoring.season_tilt !== undefined &&
    (typeof scoring.season_tilt !== 'object' ||
      !Object.keys(scoring.season_tilt).length ||
      Object.entries(scoring.season_tilt).some(
        ([month, value]) =>
          !/^([1-9]|1[0-2])$/.test(month) ||
          !Number.isFinite(value) ||
          value <= 0 ||
          value > 1
      ))
  )
    bad('.season_tilt must map months 1-12 to values above 0 and at most 1');
  for (const key of ['wind_sensitive', 'water_relevance', 'sea_relevance'])
    if (typeof scoring[key] !== 'boolean') bad(`.${key} must be boolean`);
  const hostClasses = HOST_CLASSES[HOST_MAP[region]]?.classes ?? {};
  if (
    scoring.hosts !== undefined &&
    (!Array.isArray(scoring.hosts) ||
      !scoring.hosts.length ||
      new Set(scoring.hosts).size !== scoring.hosts.length ||
      scoring.hosts.some(host => !Object.hasOwn(hostClasses, host)))
  )
    bad(
      '.hosts must list distinct classes from content/species/_host_classes.json'
    );
  for (const key of [
    'rain_weight',
    'temp_weight',
    'humidity_weight',
    'alt_weight',
    'ph_weight',
  ])
    if (
      scoring[key] !== undefined &&
      (!Number.isFinite(scoring[key]) || scoring[key] < 0)
    )
      bad(`.${key} must be a number of at least 0`);
  if (
    scoring.rain_delay_days !== undefined &&
    (!Number.isInteger(scoring.rain_delay_days) ||
      scoring.rain_delay_days < 0 ||
      scoring.rain_delay_days > 30)
  )
    bad('.rain_delay_days must be a whole number of days from 0 to 30');
  if (
    scoring.summer_rain_per_sd !== undefined &&
    (!Number.isFinite(scoring.summer_rain_per_sd) ||
      scoring.summer_rain_per_sd <= 0)
  )
    bad('.summer_rain_per_sd must be a number above 0');
  if (typeof scoring.weather_preference?.rain_first !== 'boolean')
    bad('.weather_preference.rain_first must be boolean');
}

export function webpDimensions(buffer) {
  if (
    buffer.length < 30 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    throw new Error('not a WebP file');
  }
  const kind = buffer.toString('ascii', 12, 16);
  if (kind === 'VP8X') {
    return {
      width: 1 + buffer.readUIntLE(24, 3),
      height: 1 + buffer.readUIntLE(27, 3),
    };
  }
  if (kind === 'VP8L') {
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (
    kind === 'VP8 ' &&
    buffer[23] === 0x9d &&
    buffer[24] === 0x01 &&
    buffer[25] === 0x2a
  ) {
    return {
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff,
    };
  }
  throw new Error(`unsupported WebP chunk ${kind}`);
}

export function loadManifests(root = process.cwd()) {
  const base = rel(root, 'content', 'species');
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => {
      const filename = rel(base, entry.name, 'species.json');
      if (!fs.existsSync(filename))
        throw new Error(`${path.relative(root, filename)} is missing`);
      return {
        directory: entry.name,
        filename,
        data: JSON.parse(fs.readFileSync(filename, 'utf8')),
      };
    })
    .sort(
      (a, b) =>
        (a.data.catalog?.order ?? Number.MAX_SAFE_INTEGER) -
          (b.data.catalog?.order ?? Number.MAX_SAFE_INTEGER) ||
        a.data.id.localeCompare(b.data.id)
    );
}

// `scoring` is the scoring file's content (loadScoring), or null to skip those checks.
export function validateManifests(
  entries,
  root = process.cwd(),
  { checkImages = true, scoring = null } = {}
) {
  const errors = [];
  const ids = new Map();
  const names = new Map();
  const orders = new Map();
  const translationKeys = new Map();
  for (const { directory, filename, data: m } of entries) {
    const where = path.relative(root, filename);
    if (m.schemaVersion !== 1) fail(errors, where, 'schemaVersion must be 1');
    if (!ID_RE.test(m.id || ''))
      fail(errors, where, 'id must be lowercase kebab/snake case');
    if (directory !== m.id)
      fail(errors, where, `directory must be named ${m.id}`);
    if (ids.has(m.id))
      fail(errors, where, `duplicate id (also in ${ids.get(m.id)})`);
    ids.set(m.id, where);
    if (!nonEmpty(m.scientificName))
      fail(errors, where, 'scientificName is required');
    const nameKey = String(
      m.identification?.label || m.scientificName || ''
    ).toLowerCase();
    const prior = names.get(nameKey);
    if (
      prior &&
      (!m.scientificNameGroup || m.scientificNameGroup !== prior.group)
    ) {
      fail(
        errors,
        where,
        `ambiguous scientific/BioCLIP name shared with ${prior.where}; add the same explicit scientificNameGroup to both intentional aliases`
      );
    } else names.set(nameKey, { where, group: m.scientificNameGroup });

    const c = m.catalog;
    if (!c || c.enabled !== true)
      fail(errors, where, 'catalog.enabled must be true');
    if (!nonEmpty(c?.translationKey))
      fail(errors, where, 'catalog.translationKey is required');
    if (!Number.isInteger(c?.order) || c.order < 0)
      fail(errors, where, 'catalog.order must be a non-negative integer');
    else if (orders.has(c.order))
      fail(
        errors,
        where,
        `duplicate catalog.order (also in ${orders.get(c.order)})`
      );
    else orders.set(c.order, where);
    if (nonEmpty(c?.translationKey)) {
      if (translationKeys.has(c.translationKey))
        fail(
          errors,
          where,
          `duplicate catalog.translationKey (also in ${translationKeys.get(c.translationKey)})`
        );
      else translationKeys.set(c.translationKey, where);
    }
    if (!CATEGORIES.has(c?.category))
      fail(errors, where, 'catalog.category is invalid');
    if (c?.psychoactive !== undefined && c.psychoactive !== true)
      fail(errors, where, 'catalog.psychoactive must be true or left out');
    if (c?.psychoactive && m.forecast?.routeToDish)
      fail(errors, where, 'a psychoactive species is never routed to dishes');
    for (const key of ['emoji', 'season', 'habitat'])
      if (!nonEmpty(c?.[key]))
        fail(errors, where, `catalog.${key} is required`);
    for (const key of ['seasonMonths', 'bestMonths']) {
      const byRegion = c?.[key];
      if (byRegion === undefined) continue;
      for (const [region, months] of Object.entries(byRegion ?? {})) {
        const at = `catalog.${key}.${region}`;
        if (!m.forecast?.regions?.[region]?.available)
          fail(errors, where, `${at} is not a region it grows in`);
        if (
          !Array.isArray(months) ||
          !months.length ||
          new Set(months).size !== months.length ||
          months.some(
            month => !Number.isInteger(month) || month < 1 || month > 12
          )
        )
          fail(errors, where, `${at} must be different months 1-12`);
        else if (
          key === 'bestMonths' &&
          !months.every(month => c.seasonMonths?.[region]?.includes(month))
        )
          fail(errors, where, `${at} must be in its seasonMonths`);
      }
    }
    if (!nonEmpty(c?.image?.path))
      fail(errors, where, 'catalog.image.path is required');
    else if (c.image.path !== `src/assets/species/${m.id}.webp`)
      fail(
        errors,
        where,
        `catalog.image.path must be src/assets/species/${m.id}.webp`
      );
    if (checkImages && nonEmpty(c?.image?.path)) {
      const imagePath = rel(root, c.image.path);
      if (!fs.existsSync(imagePath))
        fail(errors, where, `image is missing: ${c.image.path}`);
      else {
        try {
          const { width, height } = webpDimensions(fs.readFileSync(imagePath));
          if (width > 512 || height > 512)
            fail(
              errors,
              where,
              `image is ${width}x${height}; species images must be at most 512px per side`
            );
        } catch (error) {
          fail(errors, where, `${c.image.path}: ${error.message}`);
        }
      }
    }
    for (const locale of LOCALES) {
      for (const key of ['name', 'description', 'howTo']) {
        if (!nonEmpty(m.locales?.[locale]?.[key]))
          fail(errors, where, `locales.${locale}.${key} is missing or TODO`);
      }
    }

    const identification = m.identification;
    if (!identification || typeof identification.enabled !== 'boolean')
      fail(errors, where, 'identification.enabled must be boolean');
    if (identification?.enabled) {
      if (!nonEmpty(identification.label))
        fail(errors, where, 'identification.label is required when enabled');
      if (!['species', 'genus'].includes(identification.rank))
        fail(errors, where, 'identification.rank must be species or genus');
      if (identification.safetyReview?.status !== 'approved')
        fail(
          errors,
          where,
          'photo identification requires an approved toxic-lookalike safety review'
        );
      if (
        !identification.safetyReview?.references?.length ||
        identification.safetyReview.references.some(x => !nonEmpty(x))
      ) {
        fail(
          errors,
          where,
          'identification.safetyReview.references must contain reviewed sources'
        );
      }
      for (const reference of identification.safetyReview?.references || []) {
        if (
          nonEmpty(reference) &&
          !/^https?:\/\//i.test(reference) &&
          !fs.existsSync(rel(root, reference))
        )
          fail(
            errors,
            where,
            `identification safety reference is missing: ${reference}`
          );
      }
    }

    const forecast = m.forecast;
    if (!forecast || typeof forecast.enabled !== 'boolean')
      fail(errors, where, 'forecast.enabled must be boolean');
    if (forecast?.enabled) {
      if (typeof forecast.routeToDish !== 'boolean')
        fail(
          errors,
          where,
          'forecast.routeToDish must be boolean when forecast is enabled'
        );
      if (!forecast.regions || !Object.keys(forecast.regions).length)
        fail(errors, where, 'forecast.regions is required');
      if (
        forecast.dataColumns !== undefined &&
        (!Array.isArray(forecast.dataColumns) ||
          forecast.dataColumns.some(column => !nonEmpty(column)))
      )
        fail(
          errors,
          where,
          'forecast.dataColumns must contain valid column names'
        );
      const empirical = forecast.empiricalSeason;
      if (!empirical || typeof empirical.enabled !== 'boolean')
        fail(errors, where, 'forecast.empiricalSeason.enabled must be boolean');
      if (empirical?.enabled) {
        if (
          !Array.isArray(empirical.taxonKeys) ||
          !empirical.taxonKeys.length ||
          empirical.taxonKeys.some(key => !Number.isInteger(key) || key <= 0)
        )
          fail(
            errors,
            where,
            'forecast.empiricalSeason.taxonKeys must contain GBIF taxon keys'
          );
        if (
          !Array.isArray(empirical.references) ||
          !empirical.references.length ||
          empirical.references.some(reference => !nonEmpty(reference))
        )
          fail(
            errors,
            where,
            'forecast.empiricalSeason.references must contain reviewed sources'
          );
      }
      if (
        empirical &&
        (!Array.isArray(empirical.taxonKeys) ||
          !Array.isArray(empirical.references))
      )
        fail(
          errors,
          where,
          'forecast.empiricalSeason.taxonKeys and references must be arrays'
        );
      const rangeKeys = forecast.rangePrior?.taxonKeys;
      if (
        !Array.isArray(rangeKeys) ||
        rangeKeys.some(key => !Number.isInteger(key) || key <= 0)
      )
        fail(
          errors,
          where,
          'forecast.rangePrior.taxonKeys must contain GBIF taxon keys (empty means no range prior)'
        );
      for (const region of REGIONS)
        if (!forecast.regions?.[region])
          fail(
            errors,
            where,
            `forecast.regions.${region} is required for a forecast species`
          );
      if (
        !REGIONS.some(region => forecast.regions?.[region]?.available === true)
      )
        fail(
          errors,
          where,
          'at least one forecast region must have available set to true'
        );
      for (const [region, config] of Object.entries(forecast.regions || {})) {
        if (!REGIONS.includes(region))
          fail(errors, where, `unknown forecast region ${region}`);
        if (!config || typeof config !== 'object') {
          fail(errors, where, `forecast.regions.${region} must be an object`);
          continue;
        }
        if ('scoring' in config)
          fail(
            errors,
            where,
            `forecast.regions.${region}.scoring belongs in ${SCORING_FILE}, which is not in git`
          );
        if (typeof config.available !== 'boolean') {
          fail(
            errors,
            where,
            `forecast.regions.${region}.available must be boolean`
          );
          continue;
        }
        if (!config.available) {
          for (const key of [
            'landCover',
            'landCoverScheme',
            'scoringReferences',
            'scoringSnapshotSha256',
            'without',
          ])
            if (key in config)
              fail(
                errors,
                where,
                `forecast.regions.${region}.${key} is not allowed when available is false`
              );
          continue;
        }
        if (config.without !== undefined && forecast.compositeOf === undefined)
          fail(
            errors,
            where,
            `forecast.regions.${region}.without is only for a composite`
          );
        if (forecast.compositeOf !== undefined) {
          for (const id of config.without ?? [])
            if (!forecast.compositeOf.includes(id))
              fail(
                errors,
                where,
                `forecast.regions.${region}.without: ${id} is not in compositeOf`
              );
          for (const key of OWN_REGION_KEYS)
            if (key in config)
              fail(
                errors,
                where,
                `forecast.regions.${region}.${key} is not allowed in a composite: it takes its members'`
              );
          continue;
        }
        if (
          !Array.isArray(config.landCover) ||
          !config.landCover.length ||
          config.landCover.some(
            value =>
              !Number.isInteger(value) &&
              !(typeof value === 'string' && value.trim())
          )
        )
          fail(
            errors,
            where,
            `forecast.regions.${region}.landCover is required`
          );
        const expectedScheme = LAND_COVER_SCHEME[region];
        if (config.landCoverScheme !== expectedScheme)
          fail(
            errors,
            where,
            `forecast.regions.${region}.landCoverScheme must be ${expectedScheme}`
          );
        if (scoring)
          validateScoring(
            errors,
            `${m.id}.${SETTINGS_FROM[region] ?? region}`,
            region in SETTINGS_FROM && scoring[m.id]?.[SETTINGS_FROM[region]]
              ? {
                  ...scoring[m.id][SETTINGS_FROM[region]],
                  ...scoring[m.id][region],
                }
              : scoring[m.id]?.[region],
            region
          );
        if (
          !Array.isArray(config.scoringReferences) ||
          !config.scoringReferences.length ||
          config.scoringReferences.some(reference => !nonEmpty(reference))
        )
          fail(
            errors,
            where,
            `forecast.regions.${region}.scoringReferences must contain reviewed sources`
          );
        if (
          config.scoringSnapshotSha256 !== undefined &&
          !/^[a-f0-9]{64}$/.test(config.scoringSnapshotSha256)
        )
          fail(
            errors,
            where,
            `forecast.regions.${region}.scoringSnapshotSha256 is invalid`
          );
      }
    }
  }
  // An exactTaxa species' keys mean "named at exactly this taxon" wherever GBIF is
  // asked (species_registry.gbif_taxon_param), so no other species may use them.
  const gbifKeys = m => [
    ...(m.forecast?.empiricalSeason?.taxonKeys ?? []),
    ...(m.forecast?.rangePrior?.taxonKeys ?? []),
  ];
  for (const { filename, data: m } of entries) {
    if (!m.forecast?.exactTaxa) continue;
    for (const { data: other } of entries)
      if (
        other.id !== m.id &&
        gbifKeys(other).some(key => gbifKeys(m).includes(key))
      )
        fail(
          errors,
          path.relative(root, filename),
          `forecast.exactTaxa: ${other.id} uses the same GBIF keys`
        );
  }
  // A composite (e.g. every porcini-type bolete) is scored as the best of its
  // members at each place and day, so it needs forecast members of its own in
  // every region it is shown in.
  const byId = new Map(entries.map(({ data }) => [data.id, data]));
  for (const { filename, data: m } of entries) {
    const members = m.forecast?.enabled ? m.forecast.compositeOf : undefined;
    if (members === undefined) continue;
    const where = path.relative(root, filename);
    if (!Array.isArray(members) || !members.length) {
      fail(errors, where, 'forecast.compositeOf must list its member species');
      continue;
    }
    for (const id of members) {
      const member = byId.get(id)?.forecast;
      if (!member?.enabled || member.compositeOf !== undefined)
        fail(
          errors,
          where,
          `forecast.compositeOf: ${id} must be a forecast species`
        );
    }
    for (const region of REGIONS)
      if (
        m.forecast.regions?.[region]?.available &&
        !members.some(
          id =>
            byId.get(id)?.forecast?.regions?.[region]?.available &&
            !m.forecast.regions[region].without?.includes(id)
        )
      )
        fail(
          errors,
          where,
          `forecast.regions.${region}: none of the composite's members is available there`
        );
  }
  // The style generator clones every forecast layer from this species' layers, so it
  // has to stay a forecast species somewhere: a region it is not on (chanterelles in
  // Australia/New Zealand) takes another region's, moved onto its own source.
  if (entries.some(x => x.data.forecast?.enabled)) {
    const template = entries.find(x => x.data.id === STYLE_TEMPLATE_SPECIES);
    if (
      !template?.data.forecast?.enabled ||
      !REGIONS.some(
        region => template.data.forecast.regions?.[region]?.available
      )
    )
      fail(
        errors,
        'content/species',
        `${STYLE_TEMPLATE_SPECIES} is the declared style template: it must be a forecast species available in a region`
      );
  }
  // No leftovers: each block belongs to an available region of a forecast species
  // that is not a composite (a composite takes its members').
  if (scoring) {
    const scored = new Set(
      entries.flatMap(({ data: m }) =>
        m.forecast?.enabled && m.forecast.compositeOf === undefined
          ? REGIONS.filter(r => m.forecast.regions?.[r]?.available).map(
              r => `${m.id}.${r}`
            )
          : []
      )
    );
    for (const [id, regions] of Object.entries(scoring))
      for (const region of Object.keys(regions ?? {}))
        if (!scored.has(`${id}.${region}`))
          fail(
            errors,
            SCORING_FILE,
            `${id}.${region} is not an available region of a forecast species`
          );
  }
  return errors;
}

function catalogTs(manifests) {
  const rows = manifests.map(m => ({
    id: m.id,
    nameKey: `${m.catalog.translationKey}.name`,
    scientificName: m.scientificName,
    category: m.catalog.category,
    emoji: m.catalog.emoji,
    descriptionKey: `${m.catalog.translationKey}.description`,
    howToKey: `${m.catalog.translationKey}.howTo`,
    season: m.catalog.season,
    ...(m.catalog.seasonMonths ? { seasonMonths: m.catalog.seasonMonths } : {}),
    ...(m.catalog.bestMonths ? { bestMonths: m.catalog.bestMonths } : {}),
    habitat: m.catalog.habitat,
    ...(m.catalog.psychoactive ? { psychoactive: true } : {}),
    // A group (porcini, chanterelles) is named by its genus; a species waits for its review.
    ...(m.identification.enabled || m.forecast.compositeOf
      ? {}
      : { photoId: false }),
    ...(m.forecast.enabled
      ? {
          showOnMap: true,
          forecastRegions: REGIONS.filter(
            region => m.forecast.regions[region].available
          ),
          ...(m.forecast.compositeOf
            ? { compositeOf: m.forecast.compositeOf }
            : {}),
        }
      : {}),
  }));
  return `// GENERATED by npm run species:generate. DO NOT EDIT.\nimport type { Species } from '@/data/species';\n\nexport const GENERATED_SPECIES_DATA: Species[] = ${JSON.stringify(rows, null, 2)};\n\nexport const GENERATED_REGION_BOUNDARIES = ${JSON.stringify(REGION_BOUNDARIES, null, 2)} as const;\n`;
}

const CYRILLIC = 'абвгдеёжзийклмнопрстуфхцчшщыэюя';
const LATIN =
  'a b v g d e e zh z i y k l m n o p r s t u f kh ts ch sh shch y e yu ya'.split(
    ' '
  );

/** A species page's word for a name: lower case, a hyphen between words (an
 *  underscore runs them together for search engines), a bracketed aside left
 *  out, umlauts and ligatures written out, Russian in Latin letters (ъ and ь
 *  dropped), other accents dropped. "St George's" is one word, "cèpe d'été"
 *  two. */
export function pathWord(name, locale) {
  return name
    .replace(/\s*\([^)]*\)/g, '')
    .toLowerCase()
    .replace(/[ъь]/g, '')
    .replace(/[а-яё]/g, c => LATIN[CYRILLIC.indexOf(c)])
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/ł/g, 'l')
    .replace(/['’]/g, locale === 'en' ? '' : '-')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// Each species page's word in each language (/species/porcini/,
// /de/arten/steinpilz/). Two species can't share a word in a language, and an
// English word can't be another species' id: /species/<id>/ is the old path.
function speciesWordsTs(manifests) {
  const words = Object.fromEntries(
    manifests.map(m => [
      m.id,
      Object.fromEntries(
        LOCALES.map(locale => [
          locale,
          pathWord(m.locales[locale].name, locale),
        ])
      ),
    ])
  );
  for (const locale of LOCALES) {
    const seen = new Map();
    for (const [id, word] of Object.entries(words)) {
      if (!word[locale]) throw new Error(`${id}: no page word in ${locale}`);
      if (seen.has(word[locale]))
        throw new Error(
          `${id} and ${seen.get(word[locale])} share the page word ${word[locale]} in ${locale}`
        );
      seen.set(word[locale], id);
    }
  }
  for (const [id, word] of Object.entries(words))
    if (word.en !== id && word.en in words)
      throw new Error(`${id}: its page word ${word.en} is another species' id`);
  return `// GENERATED by npm run species:generate. DO NOT EDIT.\n// Each species page's word in each language, from its name (seo-pages.ts).\nexport const SPECIES_WORDS: Record<string, Record<string, string>> = ${JSON.stringify(words, null, 2)};\n`;
}

function routeToDishTs(manifests) {
  const config = Object.fromEntries(
    manifests
      .filter(m => m.forecast.enabled && m.forecast.routeToDish)
      .map(m => [
        m.id,
        {
          scorePropertyAliases: [
            ...new Set([
              m.id,
              `${m.id}_score`,
              ...(m.forecast.dataColumns || []),
              m.locales.en.name,
            ]),
          ],
        },
      ])
  );
  return `// GENERATED by npm run species:generate. DO NOT EDIT.\nexport const GENERATED_ROUTE_TO_DISH_SPECIES_CONFIG = ${JSON.stringify(config, null, 2)} as const;\n`;
}

function pythonCatalog(manifests) {
  const seen = new Set();
  const rows = [];
  for (const m of manifests.filter(x => x.identification.enabled)) {
    if (seen.has(m.identification.label)) continue;
    seen.add(m.identification.label);
    rows.push([m.identification.label, m.identification.rank]);
  }
  return `# GENERATED by npm run species:generate. DO NOT EDIT.\nCATALOG = ${JSON.stringify(rows, null, 2)}\nCATALOG_NAMES = {name for name, _rank in CATALOG}\n`;
}

// A composite's region: its members available there, and their land cover joined,
// so the map layer masks the habitat any of them grows in.
function compositeRegion(manifests, members, region) {
  const config = id =>
    manifests.find(x => x.id === id).forecast.regions[region];
  const present = members.filter(id => config(id)?.available);
  return {
    landCover: [...new Set(present.flatMap(id => config(id).landCover))].sort(
      (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true })
    ),
    landCoverScheme: config(present[0]).landCoverScheme,
    compositeOf: present,
  };
}

function backendRegistry(manifests) {
  const species = {};
  for (const m of manifests.filter(x => x.forecast.enabled)) {
    species[m.id] = {
      name: m.locales.en.name,
      scientificName: m.identification.enabled
        ? m.identification.label
        : m.scientificName.replace(/ spp\.$/, ''),
      identificationRank: m.identification.enabled
        ? m.identification.rank
        : 'species',
      empiricalTaxonKeys: m.forecast.empiricalSeason.enabled
        ? m.forecast.empiricalSeason.taxonKeys
        : [],
      rangeTaxonKeys: m.forecast.rangePrior.taxonKeys,
      ...(m.forecast.exactTaxa ? { exactTaxa: true } : {}),
      dataColumns: [
        ...new Set([`${m.id}_score`, ...(m.forecast.dataColumns || [])]),
      ],
      regions: Object.fromEntries(
        Object.entries(m.forecast.regions)
          .filter(([, cfg]) => cfg.available)
          .map(([region, cfg]) => [
            region,
            m.forecast.compositeOf
              ? compositeRegion(
                  manifests,
                  m.forecast.compositeOf.filter(
                    id => !cfg.without?.includes(id)
                  ),
                  region
                )
              : {
                  landCover: cfg.landCover,
                  landCoverScheme: cfg.landCoverScheme,
                  scoringReferences: cfg.scoringReferences,
                  ...(cfg.scoringSnapshotSha256
                    ? { scoringSnapshotSha256: cfg.scoringSnapshotSha256 }
                    : {}),
                },
          ])
      ),
    };
  }
  return {
    schemaVersion: 1,
    regionBoundaries: REGION_BOUNDARIES,
    settingsFrom: SETTINGS_FROM,
    species,
  };
}

function replaceDeep(value, from, to) {
  if (typeof value === 'string') return value.replaceAll(from, to);
  if (Array.isArray(value)) return value.map(v => replaceDeep(v, from, to));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, replaceDeep(v, from, to)])
    );
  return value;
}

function forecastIdsByRegion(entries) {
  const forecastEntries = entries.filter(x => x.data.forecast.enabled);
  return Object.fromEntries(
    REGIONS.map(region => [
      region,
      forecastEntries
        .filter(x => x.data.forecast.regions[region].available)
        .map(x => x.data.id),
    ])
  );
}

// A forecast species layer is `<id>_<region>` or `<id>_<region>_numbers` on one of
// the overlay sources. Both halves of that test matter: the id shape spares other
// layers that share those sources (masks, outlines, legends), the source spares
// basemap layers that happen to end in a region suffix.
function isSpeciesLayerId(id) {
  return REGION_SUFFIXES.some(
    region => id.endsWith(`_${region}`) || id.endsWith(`_${region}_numbers`)
  );
}

function reconcileStyleLayers(style, wantedIdsByRegion) {
  const out = structuredClone(style);
  const existing = new Map(out.layers.map(layer => [layer.id, layer]));
  const templates = new Map();
  for (const region of REGION_SUFFIXES) {
    const base = existing.get(`${STYLE_TEMPLATE_SPECIES}_${region}`);
    const numbers = existing.get(`${STYLE_TEMPLATE_SPECIES}_${region}_numbers`);
    if (base && numbers) templates.set(region, { base, numbers });
  }
  // A region the template species is not on takes the first region's template layers,
  // moved onto its own source (overlay-<region>, <region>_forecast).
  const [from, donor] = [...templates][0] ?? [];
  for (const region of REGION_SUFFIXES) {
    if (
      templates.has(region) ||
      !wantedIdsByRegion[region.toUpperCase()].length
    )
      continue;
    if (!donor || !out.sources?.[`overlay-${region}`])
      throw new Error(
        `style is missing the ${STYLE_TEMPLATE_SPECIES}_${region} forecast template layers`
      );
    const move = (layer, id) => ({
      ...replaceDeep(
        replaceDeep(layer, `overlay-${from}`, `overlay-${region}`),
        `${from}_forecast`,
        `${region}_forecast`
      ),
      id,
    });
    templates.set(region, {
      base: move(donor.base, `${STYLE_TEMPLATE_SPECIES}_${region}`),
      numbers: move(
        donor.numbers,
        `${STYLE_TEMPLATE_SPECIES}_${region}_numbers`
      ),
    });
  }
  if (!templates.size) return out;

  const overlaySources = new Set(
    [...templates.values()].map(({ base }) => base.source)
  );
  const isSpeciesLayer = layer =>
    overlaySources.has(layer.source) && isSpeciesLayerId(layer.id);
  // Everything before the first species layer is a non-species layer, so this index
  // is also where the block belongs inside `rest` below.
  const insertion = out.layers.findIndex(isSpeciesLayer);
  if (insertion < 0)
    throw new Error('style is missing forecast overlay layers');

  // Rebuild the whole species block in manifest order, so the layer list is a
  // function of the manifests alone: existing layers keep their paint, missing ones
  // are cloned from the region template, and a disable -> enable cycle can no longer
  // shuffle a species to the end. Fills stay below the numbers symbols, and the block
  // stays where it already sat, so basemap paint order is untouched.
  const fills = [];
  const numbers = [];
  const clone = (template, id) =>
    replaceDeep(template, `${STYLE_TEMPLATE_SPECIES}_`, `${id}_`);
  const orderedIds = [
    ...new Set(REGIONS.flatMap(region => wantedIdsByRegion[region])),
  ];
  for (const id of orderedIds) {
    for (const region of REGION_SUFFIXES) {
      if (!wantedIdsByRegion[region.toUpperCase()].includes(id)) continue;
      const template = templates.get(region);
      fills.push(existing.get(`${id}_${region}`) ?? clone(template.base, id));
      numbers.push(
        existing.get(`${id}_${region}_numbers`) ?? clone(template.numbers, id)
      );
    }
  }
  const rest = out.layers.filter(layer => !isSpeciesLayer(layer));
  out.layers = [
    ...rest.slice(0, insertion),
    ...fills,
    ...numbers,
    ...rest.slice(insertion),
  ];
  return out;
}

export async function buildArtifacts(entries, root = process.cwd()) {
  const manifests = entries.map(x => x.data);
  const artifacts = new Map();
  artifacts.set(
    'src/generated/species-catalog.ts',
    await prettier.format(catalogTs(manifests), {
      ...PRETTIER_OPTIONS,
      parser: 'typescript',
    })
  );
  artifacts.set(
    'src/generated/species-words.ts',
    await prettier.format(speciesWordsTs(manifests), {
      ...PRETTIER_OPTIONS,
      parser: 'typescript',
    })
  );
  artifacts.set(
    'src/generated/route-to-dish-species.ts',
    await prettier.format(routeToDishTs(manifests), {
      ...PRETTIER_OPTIONS,
      parser: 'typescript',
    })
  );
  artifacts.set(
    'backend/generated/species_registry.json',
    await prettier.format(json(backendRegistry(manifests)), {
      ...PRETTIER_OPTIONS,
      parser: 'json',
    })
  );
  artifacts.set('backend/tools/generated_catalog.py', pythonCatalog(manifests));

  for (const locale of LOCALES) {
    const filename = rel(
      root,
      'src',
      'i18n',
      'locales',
      locale,
      'species.json'
    );
    const current = JSON.parse(fs.readFileSync(filename, 'utf8'));
    current.list_of_species = Object.fromEntries(
      manifests.map(m => {
        // The guide's sources are for whoever edits it; no page shows them.
        const { guide, ...text } = m.locales[locale];
        const { source: _source, ...shown } = guide ?? {};
        return [
          m.catalog.translationKey,
          guide ? { ...text, guide: shown } : text,
        ];
      })
    );
    artifacts.set(
      path.relative(root, filename),
      await prettier.format(json(current), {
        ...PRETTIER_OPTIONS,
        parser: 'json',
      })
    );
  }

  return artifacts;
}

const STYLE_NAMES = [
  'funges_style.json',
  'funges_style_dark.json',
  'funges_style_positron.json',
  'funges_style_darkmatter.json',
  'funges_style_topographic.json',
];

function checkStyleLayers(entries, root) {
  const errors = [];
  const forecastEntries = entries.filter(x => x.data.forecast.enabled);
  for (const name of STYLE_NAMES) {
    const style = JSON.parse(
      fs.readFileSync(rel(root, 'public', name), 'utf8')
    );
    const layers = new Map(style.layers.map(layer => [layer.id, layer]));
    // Catches layer ids no manifest explains (a deleted species), which the
    // per-species loop below cannot see.
    try {
      const wanted = reconcileStyleLayers(style, forecastIdsByRegion(entries));
      if (JSON.stringify(style) !== JSON.stringify(wanted))
        errors.push(
          `public/${name}: forecast layers are stale (orphan or misordered); run npm run species:generate`
        );
    } catch (error) {
      errors.push(`public/${name}: ${error.message}`);
    }
    for (const region of REGION_SUFFIXES) {
      for (const entry of forecastEntries) {
        const id = entry.data.id;
        const available =
          entry.data.forecast.regions[region.toUpperCase()].available;
        for (const expected of [`${id}_${region}`, `${id}_${region}_numbers`]) {
          if (available && !layers.has(expected))
            errors.push(`public/${name}: missing forecast layer ${expected}`);
          else if (!available && layers.has(expected))
            errors.push(
              `public/${name}: unexpected unavailable forecast layer ${expected}`
            );
          else if (
            available &&
            !JSON.stringify(layers.get(expected)).includes(`${id}_score`)
          )
            errors.push(
              `public/${name}: forecast layer ${expected} does not reference ${id}_score`
            );
        }
      }
    }
  }
  return errors;
}

// The label list the app ships, and the Australia and New Zealand one that only
// readers there load. Each is row-aligned with its own matrix.
const BIOCLIP_LISTS = [
  ['bioclip-labels.ts', 'bioclip_text_embeddings.f16.bin'],
  ['bioclip-labels-anz.ts', 'bioclip_text_embeddings_anz.f16.bin'],
];

function checkBioclipLists(entries, root) {
  const errors = [];
  const kinds = new Map();
  let dim;
  for (const [labelsFile, matrixFile] of BIOCLIP_LISTS) {
    const source = rel(root, 'src', 'data', labelsFile);
    const matrix = rel(root, 'src', 'assets', matrixFile);
    const text = fs.existsSync(source) ? fs.readFileSync(source, 'utf8') : '';
    const labels = [
      ...text.matchAll(/\{ scientificName: (['"])(.*?)\1, kind: '([^']+)' \}/g),
    ].map(match => ({ name: match[2], kind: match[3] }));
    dim ??= Number(text.match(/BIOCLIP_EMBEDDING_DIM = (\d+)/)?.[1]);
    for (const { name, kind } of labels) {
      if (kinds.has(name))
        errors.push(`BioCLIP label ${name} is listed twice (${labelsFile})`);
      kinds.set(name, kind);
    }
    if (!Number.isInteger(dim) || !labels.length || !fs.existsSync(matrix))
      errors.push(
        `BioCLIP label/matrix artifacts are missing or unreadable (${labelsFile})`
      );
    else if (fs.statSync(matrix).size !== labels.length * dim * 2)
      errors.push(
        `BioCLIP label/embedding drift: ${matrixFile} should be ${labels.length * dim * 2} bytes, found ${fs.statSync(matrix).size}`
      );
  }
  for (const { data: m } of entries.filter(
    x => x.data.identification.enabled
  )) {
    if (kinds.get(m.identification.label) !== 'catalog')
      errors.push(
        `${m.id}: BioCLIP label ${m.identification.label} is not a shipped catalog row; regenerate the text matrix and run --stage verify-shipped`
      );
  }
  return errors;
}

export async function checkRepository(root = process.cwd()) {
  const entries = loadManifests(root);
  const errors = validateManifests(entries, root, {
    scoring: loadScoring(root),
  });
  if (!entries.length) errors.push('content/species: no manifests found');
  let artifacts;
  try {
    artifacts = await buildArtifacts(entries, root);
  } catch (error) {
    errors.push(`generation: ${error.message}`);
    return errors;
  }
  for (const [filename, expected] of artifacts) {
    const absolute = rel(root, filename);
    if (
      !fs.existsSync(absolute) ||
      fs.readFileSync(absolute, 'utf8') !== expected
    )
      errors.push(
        `${filename}: generated artifact is missing or stale; run npm run species:generate`
      );
  }
  errors.push(...checkStyleLayers(entries, root));

  errors.push(...checkBioclipLists(entries, root));
  return errors;
}

export async function generate(root = process.cwd()) {
  const entries = loadManifests(root);
  const errors = validateManifests(entries, root, {
    scoring: loadScoring(root),
  });
  if (errors.length) throw new Error(errors.join('\n'));
  for (const [filename, contents] of await buildArtifacts(entries, root)) {
    const absolute = rel(root, filename);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, contents);
  }
  for (const name of STYLE_NAMES) {
    const filename = rel(root, 'public', name);
    const current = JSON.parse(fs.readFileSync(filename, 'utf8'));
    const updated = reconcileStyleLayers(current, forecastIdsByRegion(entries));
    if (JSON.stringify(current) !== JSON.stringify(updated))
      fs.writeFileSync(
        filename,
        await prettier.format(json(updated), {
          ...PRETTIER_OPTIONS,
          parser: 'json',
        })
      );
  }
}

export function scaffold(id, root = process.cwd(), { forecast = false } = {}) {
  if (!ID_RE.test(id || ''))
    throw new Error('--id must use lowercase kebab/snake case');
  const directory = rel(root, 'content', 'species', id);
  const filename = rel(directory, 'species.json');
  if (fs.existsSync(filename))
    throw new Error(`${path.relative(root, filename)} already exists`);
  const locales = Object.fromEntries(
    LOCALES.map(locale => [
      locale,
      { name: 'TODO', description: 'TODO', howTo: 'TODO' },
    ])
  );
  const regions = forecast
    ? Object.fromEntries(
        REGIONS.map(region => [
          region,
          {
            available: false,
          },
        ])
      )
    : undefined;
  const existingOrders = loadManifests(root).map(
    entry => entry.data.catalog?.order ?? -1
  );
  const manifest = {
    $schema: '../_schema.json',
    schemaVersion: 1,
    id,
    scientificName: 'TODO',
    catalog: {
      enabled: true,
      order: Math.max(-1, ...existingOrders) + 1,
      translationKey: id,
      category: 'mushroom',
      emoji: '🍄',
      season: 'TODO',
      habitat: 'TODO',
      image: {
        path: `src/assets/species/${id}.webp`,
        source: 'TODO',
        author: 'TODO',
        license: 'TODO',
      },
    },
    locales,
    identification: {
      enabled: false,
      label: 'TODO',
      rank: 'species',
      safetyReview: { status: 'pending', references: [] },
    },
    forecast: {
      enabled: forecast,
      dataColumns: [],
      ...(forecast ? { routeToDish: false } : {}),
      ...(forecast
        ? {
            empiricalSeason: {
              enabled: false,
              taxonKeys: [],
              references: [],
            },
            rangePrior: { taxonKeys: [] },
          }
        : {}),
      ...(regions ? { regions } : {}),
    },
  };
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(filename, json(manifest));
  return filename;
}

function usage() {
  console.log(
    'Usage: species-manifest.mjs <scaffold --id ID [--forecast]|generate|check>'
  );
}

const invoked =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const [command] = process.argv.slice(2);
  try {
    if (command === 'generate') {
      if (process.argv.includes('--id'))
        throw new Error('--id is only supported by scaffold');
      await generate();
      console.log('Species artifacts generated.');
    } else if (command === 'check') {
      if (process.argv.includes('--id'))
        throw new Error('--id is only supported by scaffold');
      const errors = await checkRepository();
      if (!fs.existsSync(SCORING_FILE))
        console.warn(
          `${SCORING_FILE} is not here, so the scoring values were not checked (python backend/r2.py sync species_scoring.json fetches it).`
        );
      if (errors.length) {
        console.error(errors.map(x => `- ${x}`).join('\n'));
        process.exitCode = 1;
      } else
        console.log(
          'Species manifests and generated artifacts are complete and in sync.'
        );
    } else if (command === 'scaffold') {
      const i = process.argv.indexOf('--id');
      const filename = scaffold(
        i >= 0 ? process.argv[i + 1] : '',
        process.cwd(),
        { forecast: process.argv.includes('--forecast') }
      );
      console.log(
        `Created ${path.relative(process.cwd(), filename)}. Complete its TODOs and add the WebP image.`
      );
    } else {
      usage();
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
