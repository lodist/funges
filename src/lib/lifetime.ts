/**
 * "Since you were born": how the spring a person was born in, its last frost
 * and its mushroom year compare with the springs around it, and how spring has
 * moved since. Only what the lifetime check passed (ERA5 from 1951 against the
 * German, Swiss and US plant records, the weather stations and 1950-2009
 * mushroom finds) is here.
 *
 * The numbers are built offline, one record per town of 5,000+ people in
 * Europe and the US, and served as a PMTiles archive used as a key-value
 * store: tile z8/x/y holds, as JSON, the towns in it (and those within 0.1° of
 * its edge) and the mushroom years of their weather cells.
 */
import { PMTiles } from 'pmtiles';

export const LIFETIME_URL = 'https://data.fung.es/lifetime/lifetime-v1.pmtiles';
export const FIRST_YEAR = 1951;
export const LAST_YEAR = 2021;
/** Birth years with a "since then": the ten years around the birth and the
 *  last ten (NOW) must not overlap. */
export const SINCE_FIRST = 1956;
export const SINCE_LAST = 2002;
export const NOW: readonly [number, number] = [2012, 2021];
const ZOOM = 8;
/** The springs a year is set against: the 31 around it, as far as they go. */
const HALF_WINDOW = 15;
/** Days either side of the usual that read as on time. */
export const ON_TIME_DAYS = 2;
/** A town from the app's town list is matched to the nearest built one. */
const MATCH_KM = 10;

export type Continent = 'EU' | 'US';
export type PlantEvent =
  | 'hazel'
  | 'cherry'
  | 'chestnut'
  | 'elder'
  | 'lilacLeaf'
  | 'lilac'
  | 'honeysuckle';
export const EVENTS: Record<Continent, readonly PlantEvent[]> = {
  EU: ['hazel', 'cherry', 'chestnut', 'elder'],
  US: ['lilacLeaf', 'lilac', 'honeysuckle'],
};
/** Events whose 70-year shift worked out from the weather matched the
 *  records: the only ones with a "since then" where nobody wrote dates down. */
export const WEATHER_SHIFT: readonly PlantEvent[] = [
  'cherry',
  'elder',
  'lilac',
];
/** Always shown when a town has them: porcini and a chanterelle (the smooth
 *  one in the US, where the golden one failed the year test). */
const ALWAYS_MUSHROOMS = ['mushroom', 'chant', 'smooth_chant'];
const MUSHROOM_ROWS = 4;

/** [observers or stations, the birth decade's mean day ×10, NOW's ×10]. */
export type Shift = [number, number, number] | null;

export interface LifetimeTown {
  lat: number;
  lon: number;
  k: Continent;
  /** The town's weather cell: its key in the tile's `cells`. */
  c: number;
  /** Each year's day of the year of the event from FIRST_YEAR; -1 missing. */
  p: Partial<Record<PlantEvent, number[]>>;
  /** Each year's last spring frost from FIRST_YEAR: day of the year, 0 for
   *  none, -1 missing. */
  f: number[];
  /** Records, one entry per birth year from SINCE_FIRST. */
  o?: Partial<Record<PlantEvent | 'frost', Shift[]>>;
}

export interface LifetimeTile {
  towns: LifetimeTown[];
  /** Per weather cell, each mushroom's years from FIRST_YEAR as a
   *  percentage of its median year. */
  cells: Record<string, Record<string, number[]>>;
}

/** The web mercator tile at ZOOM holding a position (lifetime_build.py's tile_of). */
export function tileOf(lat: number, lon: number): [number, number] {
  const n = 2 ** ZOOM;
  const rad = (lat * Math.PI) / 180;
  return [
    Math.floor(((lon + 180) / 360) * n),
    Math.floor(
      ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n
    ),
  ];
}

let archive: PMTiles | null = null;

/** The tile holding a position; null where nothing was built. */
export async function fetchTile(
  lat: number,
  lon: number
): Promise<LifetimeTile | null> {
  archive ??= new PMTiles(LIFETIME_URL);
  const [x, y] = tileOf(lat, lon);
  const tile = await archive.getZxy(ZOOM, x, y);
  if (!tile) return null;
  return JSON.parse(new TextDecoder().decode(tile.data)) as LifetimeTile;
}

export function km(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) *
      Math.cos(lat2 * rad) *
      Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

/** The built town for a picked one: the nearest within MATCH_KM (the town
 *  list rounds positions to about a kilometre). */
export function findTown(
  tile: LifetimeTile | null,
  lat: number,
  lon: number
): LifetimeTown | null {
  let best: LifetimeTown | null = null;
  let bestKm = MATCH_KM;
  for (const town of tile?.towns ?? []) {
    const d = km(lat, lon, town.lat, town.lon);
    if (d <= bestKm) [best, bestKm] = [town, d];
  }
  return best;
}

const index = (year: number) => year - FIRST_YEAR;

/** The years a birth year is set against: the 31 around it, within the data. */
export function windowYears(year: number): [number, number] {
  return [
    Math.max(FIRST_YEAR, year - HALF_WINDOW),
    Math.min(LAST_YEAR, year + HALF_WINDOW),
  ];
}

/** A day of the event, or null where the model did not reach it. */
const plantDay = (v: number | undefined) =>
  v !== undefined && v >= -90 && v < 300 ? v : null;
/** A last frost, or null where there was none or data is missing. */
const frostDay = (v: number | undefined) =>
  v !== undefined && v > 0 ? v : null;

export interface Anomaly {
  /** Days after (+) or before (-) the mean of the years around it. */
  days: number;
  /** How many of the other years in the window it was later (or earlier) than. */
  beyond: number;
  /** The other years in the window. */
  others: number;
}

/**
 * The year's value against the mean of the years around it
 * (lifetime_page.py's anomaly()). `need` of the window's years must have a
 * value: a frost that comes only some springs is not a date to compare.
 */
export function anomaly(
  values: readonly number[],
  year: number,
  read: (v: number | undefined) => number | null = plantDay,
  need = 0.6
): Anomaly | null {
  const own = read(values[index(year)]);
  if (own === null) return null;
  const [from, to] = windowYears(year);
  const around: number[] = [];
  for (let y = from; y <= to; y++) {
    const v = read(values[index(y)]);
    if (v !== null) around.push(v);
  }
  if (around.length < need * (to - from + 1)) return null;
  const days = own - around.reduce((s, v) => s + v, 0) / around.length;
  const others = around.length - 1;
  const beyond = around.filter(v => (days >= 0 ? own > v : own < v)).length;
  return { days, beyond, others };
}

export const frostAnomaly = (frost: readonly number[], year: number) =>
  anomaly(frost, year, frostDay, 0.8);

/** Whole days, as the page says them; |days| up to ON_TIME_DAYS is on time. */
export const roundDays = (days: number) => Math.round(days);
export const onTime = (days: number) =>
  Math.abs(roundDays(days)) <= ON_TIME_DAYS;

export interface SpringRow extends Anomaly {
  event: PlantEvent;
}

export function springRows(town: LifetimeTown, year: number): SpringRow[] {
  return EVENTS[town.k].flatMap(event => {
    const values = town.p[event];
    const a = values ? anomaly(values, year) : null;
    return a ? [{ event, ...a }] : [];
  });
}

export type Verdict =
  'late' | 'fewLate' | 'onTime' | 'fewEarly' | 'early' | 'mixed';

/** The spring as one word, from its plants' mean (lifetime_page's spring_mean_days). */
export function verdict(rows: readonly SpringRow[]): Verdict {
  const days = rows.map(r => roundDays(r.days));
  if (Math.max(...days) >= 5 && Math.min(...days) <= -5) return 'mixed';
  const mean = Math.round(days.reduce((s, d) => s + d, 0) / days.length);
  if (mean >= 7) return 'late';
  if (mean > ON_TIME_DAYS) return 'fewLate';
  if (mean <= -7) return 'early';
  if (mean < -ON_TIME_DAYS) return 'fewEarly';
  return 'onTime';
}

/** The row that stood out most: the hero. */
export const heroRow = (rows: readonly SpringRow[]) =>
  rows.reduce((a, b) => (Math.abs(b.days) > Math.abs(a.days) ? b : a));

export interface MushroomYear {
  year: number;
  /** Above (+) or below (-) the window's median year, scaled to the largest. */
  bar: number;
}
export interface MushroomRow {
  species: string;
  years: MushroomYear[];
  /** 1 = the best of the window's years. */
  rank: number;
}

/**
 * The mushroom rows for a birth year: porcini and a chanterelle where the
 * town has them, then the two whose birth year ranked most extreme.
 */
export function mushroomRows(
  tile: LifetimeTile,
  town: LifetimeTown,
  year: number
): MushroomRow[] {
  const cell = tile.cells[String(town.c)] ?? {};
  const [from, to] = windowYears(year);
  const rows = Object.entries(cell).map(([species, values]) => {
    const window = values.slice(index(from), index(to) + 1);
    const sorted = [...window].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] || 1;
    const dev = window.map(v => (v - median) / median);
    const scale = Math.max(...dev.map(Math.abs)) || 1;
    const own = values[index(year)];
    // Years level with it share the middle of their ranks: whole percentages
    // tie, and a year tied with all the others is not the best of them.
    const level = window.filter(v => v === own).length - 1;
    return {
      species,
      years: dev.map((d, i) => ({ year: from + i, bar: d / scale })),
      rank: 1 + window.filter(v => v > own).length + Math.floor(level / 2),
    };
  });
  const middle = (r: MushroomRow) =>
    Math.abs(r.rank - (r.years.length + 1) / 2);
  const always = ALWAYS_MUSHROOMS.flatMap(s =>
    rows.filter(r => r.species === s)
  );
  const rest = rows
    .filter(r => !ALWAYS_MUSHROOMS.includes(r.species))
    .sort((a, b) => middle(b) - middle(a));
  return [...always, ...rest].slice(0, MUSHROOM_ROWS);
}

export type MushroomVerdict =
  | { kind: 'best' | 'worst'; place: number; years: number }
  | { kind: 'ordinary'; years: number };

/** "4th worst in 31 years" for the top or bottom third, else an ordinary year. */
export function mushroomVerdict(row: MushroomRow): MushroomVerdict {
  const n = row.years.length;
  const third = Math.floor(n / 3);
  if (row.rank <= third || row.rank === 1)
    return { kind: 'best', place: row.rank, years: n };
  if (row.rank > n - third || row.rank === n)
    return { kind: 'worst', place: n + 1 - row.rank, years: n };
  return { kind: 'ordinary', years: n };
}

/** The year as a whole: good where good years outnumber poor ones by two or more, and so on. */
export function mushroomSummary(
  rows: readonly MushroomRow[]
): 'good' | 'poor' | 'mixed' | 'ordinary' {
  const kinds = rows.map(r => mushroomVerdict(r).kind);
  const good = kinds.filter(k => k === 'best').length;
  const poor = kinds.filter(k => k === 'worst').length;
  if (good >= 2 && poor >= 2) return 'mixed';
  if (good - poor >= 2) return 'good';
  if (poor - good >= 2) return 'poor';
  return 'ordinary';
}

export interface SinceRow {
  event: PlantEvent;
  /** NOW's mean minus the birth decade's: negative is earlier. */
  days: number;
  /** Mean days of the year, when people wrote them down. */
  then?: number;
  now?: number;
  /** The observers it rests on. */
  count?: number;
}

/** The ten years around a birth: lifetime_page.py's `then`. */
export const birthDecade = (year: number): [number, number] => [
  year - 5,
  year + 4,
];

function meanOf(values: readonly number[], [from, to]: readonly number[]) {
  const picked: number[] = [];
  for (let y = from; y <= to; y++) {
    const v = plantDay(values[index(y)]);
    if (v !== null) picked.push(v);
  }
  return picked.length >= 5
    ? picked.reduce((s, v) => s + v, 0) / picked.length
    : null;
}

/**
 * How spring moved since the birth: what people wrote down within 25 km
 * where there are 5 of them, else the weather's shift for the events whose
 * shift passed. Empty outside SINCE_FIRST..SINCE_LAST.
 */
export function sinceRows(
  town: LifetimeTown,
  year: number
): { from: 'records' | 'weather'; rows: SinceRow[] } {
  if (year < SINCE_FIRST || year > SINCE_LAST)
    return { from: 'weather', rows: [] };
  const records = EVENTS[town.k].flatMap(event => {
    const shift = town.o?.[event]?.[year - SINCE_FIRST];
    if (!shift) return [];
    const [count, then, now] = shift;
    return [
      { event, days: (now - then) / 10, then: then / 10, now: now / 10, count },
    ];
  });
  if (records.length) return { from: 'records', rows: records };
  const rows = EVENTS[town.k].flatMap(event => {
    const values = town.p[event];
    if (!WEATHER_SHIFT.includes(event) || !values) return [];
    const then = meanOf(values, birthDecade(year));
    const now = meanOf(values, NOW);
    return then !== null && now !== null ? [{ event, days: now - then }] : [];
  });
  return { from: 'weather', rows };
}

/** The last frost's shift at the thermometers within 100 km, where 5 have both decades. */
export function frostSince(town: LifetimeTown, year: number) {
  if (year < SINCE_FIRST || year > SINCE_LAST) return null;
  const shift = town.o?.frost?.[year - SINCE_FIRST];
  if (!shift) return null;
  const [count, then, now] = shift;
  return { days: (now - then) / 10, count };
}

/** "1980–89", or "1995–2004" across a century. */
export function decadeLabel([from, to]: readonly [number, number]) {
  const short = Math.floor(from / 100) === Math.floor(to / 100);
  return `${from}–${short ? String(to).slice(2) : to}`;
}

/** An ordinal number as each language writes it: 4th, 4., 4e, 4.º, 4°, 4-й. */
export function ordinal(n: number, language: string) {
  switch (language.split('-')[0]) {
    case 'en': {
      const tens = n % 100;
      const suffix =
        tens >= 11 && tens <= 13
          ? 'th'
          : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[
              n % 10
            ] ?? 'th');
      return `${n}${suffix}`;
    }
    case 'fr':
      return n === 1 ? '1er' : `${n}e`;
    case 'es':
    case 'pt':
      return `${n}.º`;
    case 'it':
      return `${n}°`;
    case 'ru':
      return `${n}-й`;
    default:
      return `${n}.`;
  }
}
