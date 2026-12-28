/**
 * A planted crop's growth, by the calendar's own model (the windows builder,
 * data_tools/build_huerta_windows.py: its growth and harvest_span for one
 * sowing), fed by the warmth the crop actually had where the place's daily
 * means are known (`warm`, the night's observed days and this week's
 * forecast), else by the place's typical year. The season's turns (its
 * winter rest, its spring and the heat that ends it) stay the typical year's:
 * real days cross those lines in any cold snap or heat wave, and one cold or
 * hot day is no winter or summer. In a typical year a crop is ready on the
 * day the calendar's harvest starts and picked until its end.
 *
 * Days count as the builder's: a 365-day year (29 February is the 28th), from
 * 1 January of the year the crop went in, over four years. South of the
 * equator the year starts on 1 July, as the builder's does there: its months
 * and days then fall where the north's rules expect them (growthPlace).
 */
import type { PlaceYear } from '@/lib/huerta-wire';

/** What the model needs of a crop (the year files' `bio`, bio_rows). */
export interface Bio {
  /** Base temperature, C: no growth below it. */
  tb: number;
  /** Its class's optimum, low and high, and its maximum, C. */
  tlo: number;
  thi: number;
  tmax: number;
  /** Days to harvest where seed firms time it. */
  days: number;
  /** What frost does: tender, semi-hardy (a hard frost ends it), hardy. */
  kill: 't' | 's' | 'h';
  /** What ends its harvest with the season. */
  end: 'frost' | 'growth' | 'hold' | 'winter' | 'bulb';
  /** Weeks it is picked once ready. */
  pick: number;
  /** Heat stops it (it bolts or drops its flowers). */
  strict: boolean;
  /** The lowest temperature it lives through, C; null: none (tender). */
  hardy: number | null;
  /** It needs warm nights (chilling-sensitive). */
  night: boolean;
  /** Its class's field minimum (Lorenz & Maynard), C: where no frost comes, a
   *  tender crop's season ends with the air (seasonAir). Year files from before
   *  21 Nov 2026 lack it, and their crops are picked as before. */
  tmin?: number;
  /** For a cool-season crop with early varieties, their days: where its main
   *  crop is too slow for the season, the calendar grows it from those
   *  (CropYear.early; year files from 23 Nov 2026 on). */
  early?: number;
}

/** The place, as the model reads it. */
export interface GrowthPlace {
  lat: number;
  /** Monthly mean air (C) and sunshine (MJ m-2 day-1), January first. */
  temps: number[];
  sun: number[];
  /** Typical days of the year (1-based, 0: none): the first light (2 C),
   *  ground (0 C) and hard (-3 C) frost of autumn, and the end of the warm
   *  nights (10 C); the winter's usual low (C, null: not known). */
  light: number;
  first0: number;
  firstm3: number;
  warmEnd: number;
  low: number | null;
  /** South of the equator: the months, frost days and latitude are on the
   *  year from 1 July (growthPlace), and so is the planting day. */
  south?: boolean;
}

/** The place's daily mean air from a day: observed, then forecast. */
export interface Warm {
  start: string;
  t: (number | null)[];
}

export interface Growth {
  /** Share of the warmth it needs gathered by `day` (1: ready by warmth). */
  progress: (day: string) => number;
  /** The day it is first picked; null when not within two years. */
  ready: string | null;
  /** The last day it is picked; null with `ready`. */
  end: string | null;
}

const YEAR = 365;
const RUN = 4 * YEAR;
const NEVER = 1e6;
const R_SAT = 8; // MJ m-2 day-1: sun above which growth is not light-limited
const DORMANT = 0.1; // under this share of its pace a day, it stands still
const T_TRIAL = 19; // C: the summer mean of the seed firms' trials
const WARM_BASE = 10; // C: the warm-season base; crops on a cooler one grow on a curve below their optimum
const COOL_END = 30; // days tender crops still ripen after the warm nights end
const SEASON_MARGIN = 2; // C under a tender crop's season air where no frost comes (the builder's)
const BOLT = 21; // days a crop that stood the winter is picked after it grows again
const GARLIC_GDD = 1400; // degree days above 0 C from the spring equinox to garlic's harvest
const EQUINOX = 78; // day index of 20 March
const AUTUMN = 182; // day index + 1 of 1 July
const HALF_YEAR = 184; // days from 1 July to 1 January: the south's year starts then
const ONIONS = new Set(['onion', 'onion_sets']);
const ONION_SEED = 28; // days of leaves onions from seed need before they bulb (sets: 21)
const ONION_MILD = 5; // C: no day's normal colder, onions are sown in autumn (the builder's)
const BULB_AIR = (55 - 32) / 1.8; // C: the bottom of the onion's optimum, from which its bulbs grow (the builder's)
const RIPEN_WARM = new Set(['melon', 'watermelon']); // picked until the air cools, frost or not
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const MONTH_OF = Array.from({ length: YEAR }, (_, d) => {
  let m = 11;
  while (MONTH_START[m] > d) m--;
  return m;
});

/** Degree days a day in mean air `a`, before light (the builder's
 *  degree_days): above the crop's base up to the top of its optimum. A
 *  cool-season crop climbs to the middle of its optimum on the rise of a beta
 *  curve (Yin et al. 1995, none at its base and at its class's maximum), so a
 *  cool day counts for more than a straight line from its base gives. */
const degreeDays = (bio: Bio, a: number) => {
  const line = Math.max(0, Math.min(a, bio.thi) - bio.tb);
  const topt = (bio.tlo + bio.thi) / 2;
  if (bio.tb >= WARM_BASE || a >= topt) return line;
  const t = Math.max(a, bio.tb);
  const k = (bio.tmax - topt) / (topt - bio.tb);
  return (t - bio.tb) * ((bio.tmax - t) / (bio.tmax - topt)) ** k;
};

/** Python's and numpy's rounding: halves to even. */
const round = (x: number) => {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
};
const mod = (x: number, n: number) => ((x % n) + n) % n;

/** A YYYY-MM-DD day's index in its 365-day year. */
export function dayIndex(day: string) {
  const [, m, d] = day.split('-').map(Number);
  return MONTH_START[m - 1] + Math.min(d, m === 2 ? 28 : 31) - 1;
}

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const between = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5
  );

/** Monthly means to the 365 days, each month's mean at its middle, straight
 *  lines between (the builder's `daily`). */
export function daily(monthly: number[]) {
  const mid = (m: number) => ((m + 0.5) * YEAR) / 12;
  return Array.from({ length: YEAR }, (_, d) => {
    const x = d + 0.5;
    const k = Math.floor(x / (YEAR / 12) - 0.5);
    const x0 = mid(k);
    const w = (x - x0) / (YEAR / 12);
    return (1 - w) * monthly[mod(k, 12)] + w * monthly[mod(k + 1, 12)];
  });
}

/** Hours from sunrise to sunset (Forsythe et al. 1995), day index d. */
function dayLength(lat: number, d: number) {
  const theta =
    0.2163108 + 2 * Math.atan(0.9671396 * Math.tan(0.0086 * (d + 1 - 186)));
  const phi = Math.asin(0.39795 * Math.cos(theta));
  const L = (lat * Math.PI) / 180;
  const x =
    (Math.sin((0.8333 * Math.PI) / 180) + Math.sin(L) * Math.sin(phi)) /
    (Math.cos(L) * Math.cos(phi));
  return 24 - (24 / Math.PI) * Math.acos(Math.min(1, Math.max(-1, x)));
}

/** The day onions start to bulb: the first day the days have reached the
 *  local type's length (short-day within 30 degrees of the equator,
 *  intermediate to 36, long-day beyond; intermediate where the days stay under
 *  15 h and the winter is mild, as onions are sown in autumn there: the
 *  builder's bulb_length) and the air the bottom of the onion's optimum
 *  (BULB_AIR); NEVER where the long days never get that warm, day 171 where
 *  the days never reach that length (the builder's bulbing). */
function bulbing(place: GrowthPlace) {
  const days = Array.from({ length: YEAR }, (_, d) => dayLength(place.lat, d));
  const air = daily(place.temps);
  let length = place.lat < 30 ? 12 : place.lat < 36 ? 13.5 : 15;
  if (length === 15 && Math.max(...days) < 15 && Math.min(...air) >= ONION_MILD)
    length = 13.5;
  if (!days.slice(0, 182).some(h => h >= length)) return 171;
  const first = days.findIndex((h, d) => h >= length && air[d] >= BULB_AIR);
  return first < 0 ? NEVER : first;
}

/** The first index at or after `i` where `test` holds over the run, else NEVER. */
const nextWhere = (mask: boolean[]) => {
  const next = new Array<number>(RUN + 1).fill(NEVER);
  for (let i = RUN - 1; i >= 0; i--) next[i] = mask[i] ? i : next[i + 1];
  return (i: number) => next[Math.min(Math.max(i, 0), RUN - 1)];
};

/** Index (in the run) of day of year day1 (1-based, 0: none) on or after h. */
const after = (day1: number, h: number) => {
  const d = day1 - 1;
  if (d < 0) return NEVER;
  const base = h - mod(h, YEAR);
  return mod(h, YEAR) <= d ? base + d : base + YEAR + d;
};

/** The place's model inputs from its year; null where the year files carry
 *  no sunshine (a year kept from before the model). */
export function growthPlace(
  year: PlaceYear | null | undefined
): GrowthPlace | null {
  if (!year?.temps || !year.sun || !year.climate) return null;
  const c = year.climate;
  const lat = year.lat ?? 45;
  // Warm nights all year read 1 to 365, and 365 is no end: 0, which after()
  // reads as none (the year's turn would end a tomato in Miami in January).
  const allYear = c.warm10?.[0] === 1 && c.warm10[1] === YEAR;
  const north: GrowthPlace = {
    lat,
    temps: year.temps,
    sun: year.sun,
    light: c.light ?? 0,
    first0: c.frost?.[0] ?? 0,
    firstm3: c.hard?.[0] ?? 0,
    warmEnd: allYear ? 0 : (c.warm10?.[1] ?? 0),
    low: c.low,
  };
  if (lat >= 0) return north;
  // The south on the year from 1 July: its months half a year on, the mirrored
  // latitude's days and its days of the year from 1 July (0: none).
  const turn = (months: number[]) => [
    ...months.slice(6),
    ...months.slice(0, 6),
  ];
  const fromJuly = (day: number) =>
    day > 0 ? mod(day - 1 + HALF_YEAR, YEAR) + 1 : day;
  return {
    ...north,
    lat: -lat,
    temps: turn(year.temps),
    sun: turn(year.sun),
    light: fromJuly(north.light),
    first0: fromJuly(north.first0),
    firstm3: fromJuly(north.firstm3),
    warmEnd: fromJuly(north.warmEnd),
    south: true,
  };
}

/** The light a shaded bed gets: each month's share of an open spot's light
 *  (lib/sun bedLight), and the share the crop needs for its full pace
 *  (LIGHT_NEED). */
export interface BedLight {
  share: number[];
  need: number;
}

/** The growth of `crop` put in on `planted` at `place`; `shift` warms the
 *  spring months for a light soil (soilTemps); `bed`, a shaded bed's light,
 *  slows it by the light it lacks for its need (an open bed's pace stays
 *  the calendar's). */
export function plantedGrowth(
  crop: string,
  bio: Bio,
  place: GrowthPlace,
  planted: string,
  warm?: Warm | null,
  shift = 0,
  bed?: BedLight
): Growth {
  // In the south the planting day's index is on the year from 1 July; every
  // other day counts from it, so the dates come out as the calendar's.
  const s = dayIndex(place.south ? addDays(planted, HALF_YEAR) : planted);
  const dateAt = (i: number) => addDays(planted, i - s);
  const temps = place.temps.map((t, m) => (m < 6 ? t + shift : t));
  const normal = daily(temps);
  const sunny = daily(place.sun);
  const from = warm ? between(planted, warm.start) + s : 0;
  const air = Array.from({ length: RUN }, (_, i) => {
    const t = warm?.t[i - from];
    if (t === null || t === undefined) return normal[i % YEAR];
    return MONTH_OF[i % YEAR] < 6 ? t + shift : t;
  });

  const pace = degreeDays(bio, Math.min((bio.tlo + bio.thi) / 2, T_TRIAL));
  const need = bio.days * pace;
  // A shaded bed: the light it gets of what the crop needs for its full pace.
  const shade = bed
    ? daily(bed.share).map(share => Math.min(1, share / bed.need))
    : null;
  const rateOf = (a: number, i: number) =>
    degreeDays(bio, a) *
    Math.min(1, sunny[i % YEAR] / R_SAT) *
    (shade ? shade[i % YEAR] : 1);
  const rate = air.map(rateOf);
  const cum = [0];
  for (let i = 0; i < RUN; i++) cum.push(cum[i] + rate[i]);
  // The season's turns come from the typical year (the header says why).
  const usual = Array.from({ length: RUN }, (_, i) => normal[i % YEAR]);
  const dormant = usual.map((a, i) => rateOf(a, i) < DORMANT * pace);
  const rest = nextWhere(dormant);
  const grow = nextWhere(dormant.map(d => !d));

  // Garlic counts its warmth above 0 C from the spring equinox (or planting).
  const garlic = crop === 'garlic';
  const gdd = [0];
  if (garlic)
    for (let i = 0; i < RUN; i++) gdd.push(gdd[i] + Math.max(air[i], 0));
  const autumn = s >= AUTUMN - 1;
  const garlicFrom = autumn ? EQUINOX + YEAR : Math.max(s, EQUINOX);

  const progress = (day: string) => {
    const i = Math.min(Math.max(s + between(planted, day), 0), RUN);
    if (garlic)
      return i <= garlicFrom ? 0 : (gdd[i] - gdd[garlicFrom]) / GARLIC_GDD;
    return (cum[i] - cum[s]) / need;
  };

  let h: number;
  if (garlic) {
    const target = gdd[garlicFrom] + GARLIC_GDD;
    h = gdd.findIndex(g => g >= target);
    const season = autumn ? EQUINOX + YEAR : EQUINOX;
    if (h < 0 || h > season + 200) return { progress, ready: null, end: null };
  } else {
    const target = cum[s] + need;
    h = cum.findIndex(c => c >= target);
    if (h < 0 || h > 2 * YEAR) return { progress, ready: null, end: null };
    if (ONIONS.has(crop)) {
      // Bulbs form six weeks after the days get long and warm enough, the
      // first time they do once the plant has its leaves; never where the
      // long days never get warm enough.
      const b = bulbing(place);
      if (b >= NEVER) return { progress, ready: null, end: null };
      const start = b + 42;
      if (mod(h, YEAR) < start) h = h - mod(h, YEAR) + start;
      const leaves = s + (crop === 'onion_sets' ? 21 : ONION_SEED);
      h = Math.max(h, (leaves <= b ? b : b + YEAR) + 42);
    }
  }

  // harvest_span, for this one sowing.
  // Put in while nothing grows yet (kale in March where spring comes late), a
  // crop's winter is the next one: the end of this one is no regrowth, which
  // called it ready a week after it went in.
  const up = dormant[s] ? grow(s) : s;
  let H = h;
  let season = s;
  let slept = false;
  if (bio.end === 'growth' || bio.end === 'hold' || bio.end === 'winter') {
    for (let i = bio.end === 'winter' ? up : s; i < Math.min(H, RUN); i++)
      if (dormant[i]) slept = true;
  }
  if (bio.end === 'growth' || bio.end === 'hold') {
    const clip = Math.min(Math.max(H, 0), RUN - 1);
    if (slept && dormant[clip]) H = grow(clip);
    season = slept ? H : s;
  } else if (bio.end === 'winter') {
    const regrow = grow(rest(up));
    if (slept && H > regrow) H = regrow;
  }
  let E = H + round(7 * bio.pick);
  const lives = place.low !== null && place.low >= (bio.hardy ?? 99);
  if (bio.end === 'frost') {
    E = Math.min(E, after(place.light, s) - 1);
    E = Math.min(E, rest(H) - 1);
    // Where no frost comes, the air cooling out of its season ends it: its
    // field minimum, or 3 C under its optimum if that is higher, and no warmer
    // than the place's warmest normal, less 2 C (the builder's season_air).
    // Melons too where frost comes: their fruit ripens sweet only in warm air.
    if ((place.light === 0 || RIPEN_WARM.has(crop)) && bio.tmin !== undefined) {
      const season =
        Math.min(
          Math.max(bio.tmin, bio.tlo - 3),
          Math.max(...daily(place.temps))
        ) - SEASON_MARGIN;
      E = Math.min(E, nextWhere(usual.map(a => a < season))(H) - 1);
    }
    if (bio.night) E = Math.min(E, after(place.warmEnd, s) + COOL_END);
  } else if (bio.end !== 'bulb') {
    const hard = lives
      ? NEVER
      : after(place.first0, bio.end === 'winter' ? H : season) - 1;
    if (bio.end === 'growth') {
      E = Math.min(E, rest(H) - 1);
      if (bio.kill !== 'h') E = Math.min(E, hard);
    } else if (bio.end === 'hold') {
      E = Math.min(E, hard);
    } else {
      // Its weeks of picking count growing days only; it ends in spring
      // three weeks after it grows again, or warms to its optimum, and bolts;
      // where the winter kills it, then.
      const grown = [0];
      for (let i = 0; i < RUN; i++) grown.push(grown[i] + (dormant[i] ? 0 : 1));
      const target = grown[Math.min(Math.max(H, 0), RUN)] + 7 * bio.pick;
      const at = grown.findIndex(g => g >= target);
      E = at < 0 ? RUN + 1 : at;
      const sleep = rest(up);
      let spring = sleep < NEVER ? grow(sleep) + BOLT : NEVER;
      const coldest = after(coldestMid(normal) + 1, s);
      const warmAgain = nextWhere(usual.map(a => a >= bio.tlo))(coldest);
      spring = Math.min(spring, warmAgain + BOLT);
      E = lives
        ? Math.min(E, spring)
        : Math.min(E, winterKill(H, normal, place, bio.hardy ?? 99));
    }
    if (bio.end === 'growth' || bio.end === 'winter' || bio.strict) {
      const hot = nextWhere(usual.map(a => a > bio.tmax));
      E = Math.min(E, hot(H) - 1);
    }
  }
  return { progress, ready: dateAt(H), end: dateAt(Math.max(E, H)) };
}

/** The day index of the middle of the coldest month. */
function coldestMid(normal: number[]) {
  const sums = new Array(12).fill(0);
  const counts = new Array(12).fill(0);
  normal.forEach((t, d) => {
    sums[MONTH_OF[d]] += t;
    counts[MONTH_OF[d]] += 1;
  });
  const means = sums.map((s, m) => s / counts[m]);
  return 14 + MONTH_START[means.indexOf(Math.min(...means))];
}

/** The day the winter after H kills a crop that takes `hardy` C at most:
 *  the first -3 C frost for one that takes no more, else as far on from it
 *  towards the middle of the coldest month as its limit is towards the low. */
function winterKill(
  H: number,
  normal: number[],
  place: GrowthPlace,
  hardy: number
) {
  const mid = coldestMid(normal) + 1;
  const low = place.low;
  const gap = place.firstm3 > 0 ? mod(mid - (place.firstm3 - 1), YEAR) : 0;
  // Its winter low not known: the first hard frost ends it, the safe guess
  // (an unknown low gave no day at all, and the planner failed on it).
  const share =
    hardy < -3 && low !== null
      ? Math.min(1, Math.max(0, (-3 - hardy) / Math.max(-3 - low, 1e-6)))
      : 0;
  return after(mid + 1, H) - gap + round(share * gap);
}
