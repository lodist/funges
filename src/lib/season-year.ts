/**
 * A mushroom's year by the day: the season atlas's 12-month curves read between
 * month mids (as the forecast blends them), for the reports that play the year.
 * Free of the app's runtime, like season-atlas.ts.
 */
import {
  ATLAS_RAMP,
  type AtlasCurve,
  IN_SEASON,
  SOLID_RECORDS,
  blendMonths,
  curveAt,
} from './season-atlas';

export const YEAR_DAYS = 365;
/** The first day of each month, and the year's end. */
export const MONTH_FIRST_DAY = [
  1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335, 366,
];

/** [first day, last day] of a run in season; it wraps past December when the
 *  last comes before the first. */
export type DaySpan = [number, number];

/** The runs of days at or above half the peak, by first day. */
export function daySpans(curve: number[], level = IN_SEASON): DaySpan[] {
  const on = Array.from(
    { length: YEAR_DAYS },
    (_, i) => curveAt(curve, i + 1) >= level
  );
  if (on.every(Boolean)) return [[1, YEAR_DAYS]];
  const spans: DaySpan[] = [];
  on.forEach((is, i) => {
    if (!is || on[(i + YEAR_DAYS - 1) % YEAR_DAYS]) return;
    let last = i;
    while (on[(last + 1) % YEAR_DAYS]) last++;
    spans.push([i + 1, (last % YEAR_DAYS) + 1]);
  });
  return spans;
}

export const spanLength = ([from, to]: DaySpan): number =>
  ((to - from + YEAR_DAYS) % YEAR_DAYS) + 1;

export const daysFrom = (day: number, to: number): number =>
  (to - day + YEAR_DAYS) % YEAR_DAYS;

export const inSpan = (span: DaySpan, day: number): boolean =>
  daysFrom(span[0], day) < spanLength(span);

/** Where the year stands: in season with days left, or days until it is. */
export type SeasonStatus =
  | { kind: 'allYear' }
  | { kind: 'now'; days: number; span: DaySpan }
  | { kind: 'next'; days: number; span: DaySpan };

export function seasonStatus(
  curve: number[],
  today: number
): SeasonStatus | null {
  const spans = daySpans(curve);
  if (!spans.length) return null;
  if (spanLength(spans[0]) === YEAR_DAYS) return { kind: 'allYear' };
  const now = spans.find(s => inSpan(s, today));
  if (now) return { kind: 'now', days: daysFrom(today, now[1]) + 1, span: now };
  const next = spans.reduce((a, b) =>
    daysFrom(today, b[0]) < daysFrom(today, a[0]) ? b : a
  );
  return { kind: 'next', days: daysFrom(today, next[0]), span: next };
}

/** Where a year that plays by itself begins: today while in season, else a
 *  little before the next season, so it doesn't open on months of nothing. */
export const RUN_UP_DAYS = 20;
export function openingDay(curve: number[], today: number): number {
  const status = seasonStatus(curve, today);
  return status?.kind === 'next' && status.days > RUN_UP_DAYS
    ? ((status.span[0] - RUN_UP_DAYS - 1 + YEAR_DAYS) % YEAR_DAYS) + 1
    : today;
}

/** The day a curve is highest: the middle of its peak month. */
export function peakDay(curve: number[]): number {
  let best = 1;
  for (let day = 1; day <= YEAR_DAYS; day++)
    if (curveAt(curve, day) > curveAt(curve, best)) best = day;
  return best;
}

export interface SeasonRow {
  id: string;
  spans: DaySpan[];
  peak: number;
}

/** Curves as rows for a calendar, the earliest peak first. The year turns
 *  where the fewest are in season, so a winter season isn't sorted as both
 *  the first and the last. */
export function seasonRows(curves: [string, AtlasCurve][]): {
  rows: SeasonRow[];
  /** The day the calendar's order starts from. */
  turn: number;
} {
  const rows = curves
    .map(([id, { curve }]) => ({
      id,
      spans: daySpans(curve),
      peak: peakDay(curve),
    }))
    .filter(r => r.spans.length);
  let turn = 1;
  let quietest = Infinity;
  for (const day of MONTH_FIRST_DAY.slice(0, 12)) {
    const busy = curves.reduce((n, [, c]) => n + curveAt(c.curve, day), 0);
    if (busy < quietest) [quietest, turn] = [busy, day];
  }
  rows.sort(
    (a, b) =>
      daysFrom(turn, a.peak) - daysFrom(turn, b.peak) ||
      a.id.localeCompare(b.id)
  );
  return { rows, turn };
}

/** Only the places whose curve is their own, not borrowed from similar
 *  climates: a comparison of places must not compare a place with itself. */
export const ownCurves = (curves: [string, AtlasCurve | undefined][]) =>
  curves.filter(
    (entry): entry is [string, AtlasCurve] =>
      (entry[1]?.records ?? 0) >= SOLID_RECORDS
  );

/** How many of a place's mushrooms are in season on a day. */
export const inSeasonOn = (
  species: Record<string, AtlasCurve>,
  day: number
): string[] =>
  Object.keys(species).filter(
    key => curveAt(species[key].curve, day) >= IN_SEASON
  );

/** The month (0-11) with the most mushrooms in season, by its middle. */
export function fullestMonth(species: Record<string, AtlasCurve>): {
  month: number;
  count: number;
} {
  let best = { month: 0, count: -1 };
  for (let month = 0; month < 12; month++) {
    const count = Object.values(species).filter(
      s => s.curve[month] >= IN_SEASON
    ).length;
    if (count > best.count) best = { month, count };
  }
  return best;
}

/** The map frames' green channel at each ramp stop: it only ever rises, so a
 *  pixel's green says how far along the ramp it is. */
const GREENS = ATLAS_RAMP.map(hex => parseInt(hex.slice(3, 5), 16));

export function rampValue(green: number): number {
  const hi = GREENS.findIndex(g => g >= green);
  if (hi <= 0) return hi === 0 ? 0 : 1;
  const f = (green - GREENS[hi - 1]) / (GREENS[hi] - GREENS[hi - 1]);
  return (hi - 1 + f) / (GREENS.length - 1);
}

/** The 12 stacked month frames' pixels (RGBA) as values 0-1, NaN where the
 *  map holds no curve. */
export function decodeFrames(pixels: Uint8ClampedArray): Float32Array {
  const table = Array.from({ length: 256 }, (_, g) => rampValue(g));
  const values = new Float32Array(pixels.length / 4);
  for (let i = 0; i < values.length; i++)
    values[i] = pixels[4 * i + 3] ? table[pixels[4 * i + 1]] : NaN;
  return values;
}

/** Month frames carried `steps` cells past their edge, each new cell the mean of
 *  its neighbours: a line drawn from the field then reaches the coast, which the
 *  coarse cells stop short of. */
export function spread(
  frames: Float32Array,
  width: number,
  height: number,
  steps: number
): Float32Array {
  const size = width * height;
  let now = frames;
  for (let step = 0; step < steps; step++) {
    const next = now.slice();
    for (let i = 0; i < now.length; i++) {
      if (!Number.isNaN(now[i])) continue;
      const frame = Math.floor(i / size) * size;
      const x = (i - frame) % width;
      const y = Math.floor((i - frame) / width);
      let sum = 0;
      let known = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height)
            continue;
          const v = now[frame + (y + dy) * width + x + dx];
          if (Number.isNaN(v)) continue;
          sum += v;
          known++;
        }
      if (known) next[i] = sum / known;
    }
    now = next;
  }
  return now;
}

/** Month frames smoothed over the neighbouring cells: a line drawn from them
 *  follows the season, not single cells. */
export function smooth(
  frames: Float32Array,
  width: number,
  height: number
): Float32Array {
  const size = width * height;
  const out = new Float32Array(frames.length);
  for (let i = 0; i < frames.length; i++) {
    const frame = Math.floor(i / size) * size;
    const x = (i - frame) % width;
    const y = Math.floor((i - frame) / width);
    let sum = 0;
    let weight = 0;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height)
          continue;
        const v = frames[frame + (y + dy) * width + x + dx];
        if (Number.isNaN(v)) continue;
        const w = 1 / (1 + dx * dx + dy * dy);
        sum += v * w;
        weight += w;
      }
    out[i] = Number.isNaN(frames[i]) ? NaN : sum / weight;
  }
  return out;
}

/** One day's values, between its two month frames, into `out`. */
export function fieldOn(
  frames: Float32Array,
  day: number,
  out: Float32Array
): Float32Array {
  const size = out.length;
  const [a, b, f] = blendMonths(day);
  for (let i = 0; i < size; i++)
    out[i] = frames[a * size + i] * (1 - f) + frames[b * size + i] * f;
  return out;
}
