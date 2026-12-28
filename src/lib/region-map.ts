/**
 * The geometry of the Data page's region map: land and region outlines on a
 * plain map (longitude shrunk by the cosine of one latitude per continent, so
 * two regions of a continent share one sheet and the view can glide between
 * them), and the colours a reading gives an outline.
 */
import type { ForagingRow, RegionId } from '@/lib/data';

export type Position = [number, number];
export type Box = [number, number, number, number]; // x min, y min, x max, y max

export interface Sheet {
  /** The season atlas place whose land this sheet draws. */
  land: 'europe' | 'united-states' | 'australia-and-new-zealand' | 'russia';
  /** The latitude drawn true. */
  latitude: number;
  /** The part a view of the whole sheet fits, [west, south, east, north]. */
  core?: Box;
  /** Where the data ends mid-land, the land fades out instead of stopping at a
   *  ruler's edge: from this longitude and latitude to those. */
  fade?: { east: [number, number]; south: [number, number] };
}
const EUROPE: Sheet = {
  land: 'europe',
  latitude: 52,
  core: [-22, 37, 33, 70.5],
  fade: { east: [38, 42.4], south: [35.2, 34.1] },
};
const UNITED_STATES: Sheet = { land: 'united-states', latitude: 39 };
export const SHEETS: Record<RegionId, Sheet> = {
  NE: EUROPE,
  SE: EUROPE,
  USE: UNITED_STATES,
  USW: UNITED_STATES,
  ANZ: { land: 'australia-and-new-zealand', latitude: -34 },
  RU: { land: 'russia', latitude: 60 },
};

/** A longitude and latitude on a sheet, y growing southwards. */
export const onSheet = (sheet: Sheet, [lon, lat]: Position): Position => [
  lon * Math.cos((sheet.latitude * Math.PI) / 180),
  -lat,
];

/** The outer rings of a zone's shape. */
export const outerRings = (
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon
): Position[][] =>
  (geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.coordinates
  ).map(polygon => polygon[0] as Position[]);

/** Rings as one SVG path on the sheet. */
export const pathOf = (sheet: Sheet, rings: Position[][]): string =>
  rings
    .map(
      ring =>
        `M${ring
          .map(p =>
            onSheet(sheet, p)
              .map(v => v.toFixed(3))
              .join(' ')
          )
          .join('L')}Z`
    )
    .join('');

export function boxOf(sheet: Sheet, rings: Position[][]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings)
    for (const p of ring) {
      const [x, y] = onSheet(sheet, p);
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
  return box;
}

export const joinBoxes = (boxes: Box[]): Box => [
  Math.min(...boxes.map(b => b[0])),
  Math.min(...boxes.map(b => b[1])),
  Math.max(...boxes.map(b => b[2])),
  Math.max(...boxes.map(b => b[3])),
];

/** A name on the map: its middle and size in pixels, the higher `rank` first. */
export interface MapLabel {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rank: number;
}

/** The names that would stand on a higher ranked one: Russia has nine regions west of
 *  the Urals and as many across Siberia, so not all have room until the map is closer. */
export function crowdedLabels(labels: MapLabel[]): Set<string> {
  const shown: MapLabel[] = [];
  const crowded = new Set<string>();
  for (const label of [...labels].sort((a, b) => b.rank - a.rank)) {
    const clash = shown.some(
      other =>
        Math.abs(other.x - label.x) < (other.width + label.width) / 2 &&
        Math.abs(other.y - label.y) < (other.height + label.height) / 2
    );
    if (clash) crowded.add(label.id);
    else shown.push(label);
  }
  return crowded;
}

/** What the map shows: the sheet point in the middle and pixels per unit. */
export interface View {
  x: number;
  y: number;
  scale: number;
}

/** The view that fits `box` into width × height pixels with a margin. */
export function fitBox(
  [x0, y0, x1, y1]: Box,
  width: number,
  height: number,
  margin: number
): View {
  return {
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
    scale: Math.max(
      0.01,
      Math.min(
        (width - 2 * margin) / Math.max(x1 - x0, 1e-6),
        (height - 2 * margin) / Math.max(y1 - y0, 1e-6)
      )
    ),
  };
}

/** Part of the way from one view to another; the zoom moves by ratio, so it
 *  feels even all along. */
export const blendViews = (a: View, b: View, f: number): View => ({
  x: a.x + (b.x - a.x) * f,
  y: a.y + (b.y - a.y) * f,
  scale: a.scale * (b.scale / a.scale) ** f,
});

/** What an outline's colour can tell. */
export type Reading = 'rain' | 'temperature' | 'humidity';
export const READINGS: readonly Reading[] = ['rain', 'temperature', 'humidity'];

const READING_KEY = {
  rain: 'precip_mm',
  temperature: 'temp_avg',
  humidity: 'humidity',
} as const satisfies Record<Reading, keyof ForagingRow>;

export const readingOf = (row: ForagingRow | undefined, reading: Reading) =>
  row?.[READING_KEY[reading]];

type Tone = [number, number, number]; // OKLCH lightness, chroma, hue
const tone = (a: Tone, b: Tone, f: number) =>
  `oklch(${(a[0] + (b[0] - a[0]) * f).toFixed(3)} ${(a[1] + (b[1] - a[1]) * f).toFixed(3)} ${b[2]})`;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

// The measurement charts' angles (index.css, --chart-*) lifted for the deep
// green the map stands on: water from a dim to a bright blue, temperature from
// blue over sand to amber.
const DRY: Tone = [0.6, 0.03, 245];
const WET: Tone = [0.82, 0.11, 245];
const COLD: Tone = [0.74, 0.12, 245];
const MILD: Tone = [0.9, 0.04, 90];
const HOT: Tone = [0.76, 0.16, 55];

/** Each reading's ends (and temperature's middle), as the legend prints them. */
export const READING_STOPS: Record<Reading, number[]> = {
  rain: [0, 15],
  temperature: [-5, 10, 25],
  humidity: [50, 100],
};

/** The outline colour of a value; null (no reading that day) is the driest. */
export function readingColour(
  reading: Reading,
  value: number | null | undefined
): string {
  if (value == null) return tone(DRY, DRY, 0);
  if (reading === 'temperature') {
    const [low, middle, high] = READING_STOPS.temperature;
    return value <= middle
      ? tone(MILD, COLD, clamp((middle - value) / (middle - low)))
      : tone(MILD, HOT, clamp((value - middle) / (high - middle)));
  }
  return tone(DRY, WET, readingStrength(reading, value));
}

/** How strongly an outline shines, 0-1: how wet it was, or how far the
 *  temperature was from the middle. */
export function readingStrength(
  reading: Reading,
  value: number | null | undefined
): number {
  if (value == null) return 0;
  const stops = READING_STOPS[reading];
  if (reading === 'temperature')
    return clamp(Math.abs(value - stops[1]) / (stops[1] - stops[0]));
  const f = clamp((value - stops[0]) / (stops[1] - stops[0]));
  // Rain by its root: 2 mm and 8 mm differ more to a forager than 10 and 16.
  return reading === 'rain' ? Math.sqrt(f) : f;
}
