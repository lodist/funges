/**
 * Paints the habitat view's tiles from the heights in the habitat files: one bar a
 * column, lit from the west-south-west, tall ones standing in front of what is
 * behind them. Pure arithmetic on arrays, run in habitat.worker.ts.
 */

/** Columns along one side of a stored piece. */
export const PIECE = 256;
/** The stored zoom of the finest columns; each zoom below merges 2 x 2 of them. */
const FINEST_PIECE_ZOOM = 7;
export const TILE = 512;

// Stored steps to heights: 0 is no habitat, 1 to 24 run from LOW to HIGH.
const STEPS = 24;
const LOW = 0.04;
const HIGH = 1.05;
const HEIGHTS = Float32Array.from({ length: 256 }, (_, step) =>
  step ? LOW + ((step - 1) / (STEPS - 1)) * (HIGH - LOW) : 0
);

/** Per tile zoom: how often the columns are merged, a column's width and the
 *  height of a full one, in tile pixels. */
const ZOOMS: Record<number, { level: number; width: number; height: number }> =
  {
    3: { level: 4, width: 3, height: 32 },
    4: { level: 3, width: 3, height: 43 },
    5: { level: 2, width: 3, height: 58 },
    6: { level: 1, width: 3, height: 64 },
    7: { level: 1, width: 6, height: 80 },
    8: { level: 0, width: 6, height: 120 },
    9: { level: 0, width: 12, height: 120 },
  };

// The colours, low to high: the score ramp down to its burgundy and on to near black
// on the light themes, ember to gold on the dark ones. Under the lowest nothing is
// drawn and the basemap shows.
export const HABITAT_RAMP = {
  ember: [
    [0, '#f7c99c'],
    [14, '#f6b988'],
    [27, '#ef9562'],
    [42, '#e0603b'],
    [58, '#c02a35'],
    [74, '#800020'],
    [88, '#4a0a26'],
    [100, '#25091c'],
  ],
  night: [
    [0, '#8a3b2f'],
    [14, '#a34632'],
    [27, '#c75a3a'],
    [42, '#e67a3f'],
    [58, '#f79a3a'],
    [74, '#ffc84f'],
    [88, '#ffe9a0'],
    [100, '#fffbe8'],
  ],
} as const;
export type HabitatPalette = keyof typeof HABITAT_RAMP;

const SHADES = 256;
const shades = (palette: HabitatPalette): Float32Array => {
  const ramp = HABITAT_RAMP[palette];
  const table = new Float32Array(SHADES * 3);
  for (let i = 0; i < SHADES; i++) {
    const at = (i / (SHADES - 1)) * 100;
    const next = Math.max(
      1,
      ramp.findIndex(([stop]) => stop >= at)
    );
    const [from, a] = ramp[next - 1];
    const [to, b] = ramp[next];
    const t = (at - from) / (to - from);
    for (let q = 0; q < 3; q++) {
      const channel = (hex: string) =>
        parseInt(hex.slice(1 + 2 * q, 3 + 2 * q), 16);
      table[i * 3 + q] = channel(a) * (1 - t) + channel(b) * t;
    }
  }
  return table;
};
const SHADE_TABLES: Partial<Record<HabitatPalette, Float32Array>> = {};

// The sun is a soft disc and the sky a dome: what a column sees of either is its
// light. [bearing, elevation] in degrees, bearings clockwise from east.
const SPREAD = [
  -1.73, -1.15, -0.81, -0.55, -0.32, -0.1, 0.1, 0.32, 0.55, 0.81, 1.15, 1.73,
];
const SUN = SPREAD.map((spread, i) => [
  156 + 11 * spread,
  32 + 7 * SPREAD[(i * 5 + 2) % 12],
]);
const SKY = Array.from({ length: 8 }, (_, i) => [i * 137.5, 18 + i * 7.5]);
const SUN_SHARE = 0.7;

interface Ray {
  /** Where the ray passes, as offsets into the window, and how high it is there. */
  offsets: Int32Array;
  rises: Float32Array;
  weight: number;
}

/** What is needed around a tile, in columns. */
const margins = (tallest: number) => ({
  left: Math.ceil(2.6 * tallest) + 1,
  right: Math.ceil(0.9 * tallest) + 1,
  above: Math.ceil(0.9 * tallest) + 1,
  // The columns under the tile's lower edge that reach up into it, and what
  // shades those.
  below: Math.ceil(HIGH * tallest) + Math.ceil(1.6 * tallest) + 1,
});

function raysFor(tallest: number, stride: number): Ray[] {
  const room = margins(tallest);
  const down = Math.ceil(1.6 * tallest);
  const trace = ([bearing, elevation]: number[], i: number, sun: boolean) => {
    const angle = (bearing * Math.PI) / 180;
    const slope = Math.tan((elevation * Math.PI) / 180);
    const reach = tallest * (sun ? 2.6 : 0.9);
    const offsets: number[] = [];
    const rises: number[] = [];
    for (let d = 1 + (i % 3) * 0.33; d < reach; d = d * 1.07 + 0.6) {
      const dx = Math.floor(Math.cos(angle) * d + 0.5);
      const dy = Math.floor(Math.sin(angle) * d + 0.5);
      if (-dx > room.left || dx > room.right || -dy > room.above || dy > down)
        break;
      offsets.push(dy * stride + dx);
      rises.push(d * slope);
    }
    return {
      offsets: Int32Array.from(offsets),
      rises: Float32Array.from(rises),
      weight: sun ? SUN_SHARE / SUN.length : (1 - SUN_SHARE) / SKY.length,
    };
  };
  return [
    ...SUN.map((ray, i) => trace(ray, i, true)),
    ...SKY.map((ray, i) => trace(ray, i, false)),
  ];
}

/** The part of the column grid a tile needs. */
function windowOf(z: number, x: number, y: number) {
  const { level, width, height } = ZOOMS[z];
  const room = margins(height / width);
  const firstColumn = Math.floor((x * TILE) / width);
  const firstRow = Math.floor((y * TILE) / width);
  const west = firstColumn - room.left;
  const north = firstRow - room.above;
  return {
    level,
    width,
    height,
    room,
    west,
    north,
    columns: Math.ceil(((x + 1) * TILE) / width) + room.right - west,
    rows: Math.ceil(((y + 1) * TILE) / width) + room.below - north,
    /** The tile's corner, in pixels into its first column and row. */
    insetX: x * TILE - firstColumn * width,
    insetY: y * TILE - firstRow * width,
  };
}

export type PieceId = readonly [z: number, x: number, y: number];

/** The stored pieces the tile is painted from. */
export function piecesFor(z: number, x: number, y: number): PieceId[] {
  const { level, west, north, columns, rows } = windowOf(z, x, y);
  const zoom = FINEST_PIECE_ZOOM - level;
  const pieces: PieceId[] = [];
  for (
    let py = Math.max(0, Math.floor(north / PIECE));
    py * PIECE < north + rows && py < 2 ** zoom;
    py++
  )
    for (
      let px = Math.max(0, Math.floor(west / PIECE));
      px * PIECE < west + columns && px < 2 ** zoom;
      px++
    )
      pieces.push([zoom, px, py]);
  return pieces;
}

const TOP_LIGHT = 0.06;
const EDGE = 0.78;
const FADE_TO = 0.08;
const FOOT = 0.06;
const smooth = (t: number) => {
  const u = Math.min(Math.max(t, 0), 1);
  return u * u * (3 - 2 * u);
};

/** The tile's pixels (RGBA), or null where nothing grows. */
export function paintTile(
  z: number,
  x: number,
  y: number,
  palette: HabitatPalette,
  pieces: readonly (readonly [PieceId, Uint8Array | undefined])[]
): Uint8ClampedArray<ArrayBuffer> | null {
  const { width, height, room, west, north, columns, rows, insetX, insetY } =
    windowOf(z, x, y);
  const heights = new Float32Array(columns * rows);
  let highest = 0;
  for (const [[, px, py], piece] of pieces) {
    if (!piece) continue;
    const left = Math.max(west, px * PIECE);
    const right = Math.min(west + columns, (px + 1) * PIECE);
    const top = Math.max(north, py * PIECE);
    const bottom = Math.min(north + rows, (py + 1) * PIECE);
    for (let r = top; r < bottom; r++)
      for (let c = left; c < right; c++) {
        const tall = HEIGHTS[piece[(r - py * PIECE) * PIECE + c - px * PIECE]];
        heights[(r - north) * columns + c - west] = tall;
        if (tall > highest) highest = tall;
      }
  }
  if (!highest) return null;

  const scale = height / width;
  const rays = raysFor(scale, columns);
  const lightAt = (cell: number) => {
    const own = heights[cell] * scale;
    const over = highest * scale - own;
    let light = 0;
    for (const { offsets, rises, weight } of rays) {
      let clear = true;
      for (let i = 0; i < offsets.length && rises[i] < over; i++)
        if (heights[cell + offsets[i]] * scale > own + rises[i] + 0.35) {
          clear = false;
          break;
        }
      if (clear) light += weight;
    }
    return 0.52 + 0.48 * light;
  };

  const colours = (SHADE_TABLES[palette] ??= shades(palette));
  const pixels = new Uint8ClampedArray(TILE * TILE * 4);
  // A column's face and its darker edge, each painted once and copied across.
  const face = new Float32Array(TILE * 4);
  const edge = new Float32Array(TILE * 4);
  const top = Math.max(1, width >> 1);
  const lastRow = rows - 1 - Math.ceil(1.6 * scale);
  let painted = false;
  for (let column = 0; column * width - insetX < TILE; column++) {
    face.fill(0);
    edge.fill(0);
    let any = false;
    // Front to back: what is already covered stays.
    for (let row = lastRow; row >= room.above; row--) {
      const cell = row * columns + column + room.left;
      const tall = Math.min(heights[cell], 1);
      if (tall <= LOW) continue;
      const foot = (row - room.above + 1) * width - insetY;
      const roof = Math.floor(foot - tall * height + 0.5);
      if (roof - top >= TILE) continue;
      const start = Math.max(roof - top, 0);
      const end = Math.min(foot, TILE);
      if (end <= start) continue;
      const solid = smooth((tall - LOW) / (FADE_TO - LOW));
      let light = -1;
      for (let py = end - 1; py >= start; py--) {
        const at = py * 4;
        const rest = 1 - face[at + 3];
        if (rest < 0.004) continue;
        if (light < 0) light = lightAt(cell);
        const isTop = py < roof;
        const level = isTop ? tall : Math.min((foot - py) / height, tall);
        const cover = rest * solid * (isTop ? 1 : smooth(level / FOOT));
        const shade = Math.floor(level * (SHADES - 1)) * 3;
        const white = isTop ? 255 * TOP_LIGHT : 0;
        const mix = isTop ? 1 - TOP_LIGHT : 1;
        const lit = isTop ? light : light * 0.92;
        const litEdge = isTop ? light * (0.9 + 0.1 * EDGE) : lit * EDGE;
        for (let q = 0; q < 3; q++) {
          const colour = colours[shade + q] * mix;
          face[at + q] += cover * (colour * lit + white);
          edge[at + q] += cover * (colour * litEdge + white);
        }
        face[at + 3] += cover;
        any = true;
      }
    }
    if (!any) continue;
    painted = true;
    const from = Math.max(column * width - insetX, 0);
    const to = Math.min((column + 1) * width - insetX, TILE);
    for (let px = from; px < to; px++) {
      const source = px + insetX === (column + 1) * width - 1 ? edge : face;
      for (let py = 0; py < TILE; py++) {
        const cover = face[py * 4 + 3];
        if (!cover) continue;
        const at = (py * TILE + px) * 4;
        for (let q = 0; q < 3; q++) pixels[at + q] = source[py * 4 + q] / cover;
        pixels[at + 3] = cover * 255;
      }
    }
  }
  return painted ? pixels : null;
}
