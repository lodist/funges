/// <reference lib="webworker" />
import { PMTiles } from 'pmtiles';
import {
  paintTile,
  PIECE,
  piecesFor,
  TILE,
  type HabitatPalette,
  type PieceId,
} from '@/lib/habitat-painter';

/** Reads the habitat files and paints their tiles, off the main thread: a tile takes
 *  long enough that a pan over a dozen new ones would stutter. */
export type HabitatRequest =
  | {
      id: number;
      url: string;
      z: number;
      x: number;
      y: number;
      palette: HabitatPalette;
    }
  | { id: number; cancel: true };
export type HabitatResponse =
  { id: number; tile: ImageBitmap | null } | { id: number; error: string };

const files = new Map<string, PMTiles>();
const cancelled = new Set<number>();

// Neighbouring tiles and both themes are painted from the same few pieces.
const KEPT_PIECES = 48;
const pieces = new Map<string, Promise<Uint8Array | undefined>>();
function pieceOf(url: string, [z, x, y]: PieceId) {
  const key = `${url}/${z}/${x}/${y}`;
  const kept = pieces.get(key);
  if (kept) {
    pieces.delete(key);
    pieces.set(key, kept);
    return kept;
  }
  let file = files.get(url);
  if (!file) files.set(url, (file = new PMTiles(url)));
  const piece = file
    .getZxy(z, x, y)
    .then(found => found && new Uint8Array(found.data))
    .then(heights => {
      if (heights && heights.length !== PIECE * PIECE)
        throw new Error(`habitat piece ${key} has ${heights.length} columns`);
      return heights;
    });
  // A failed read is tried again the next time, not remembered.
  piece.catch(() => pieces.delete(key));
  pieces.set(key, piece);
  if (pieces.size > KEPT_PIECES) pieces.delete(pieces.keys().next().value!);
  return piece;
}

const answer = (response: HabitatResponse, transfer: Transferable[] = []) =>
  self.postMessage(response, { transfer });

self.onmessage = async ({ data }: MessageEvent<HabitatRequest>) => {
  if ('cancel' in data) {
    cancelled.add(data.id);
    return;
  }
  const { id, url, z, x, y, palette } = data;
  try {
    const stored = await Promise.all(
      piecesFor(z, x, y).map(
        async piece => [piece, await pieceOf(url, piece)] as const
      )
    );
    // Lets the cancellations of a fast pan in before the next tile is painted.
    await new Promise(resolve => setTimeout(resolve));
    if (cancelled.has(id)) return;
    const pixels = paintTile(z, x, y, palette, stored);
    if (!pixels) return answer({ id, tile: null });
    const tile = await createImageBitmap(new ImageData(pixels, TILE, TILE));
    answer({ id, tile }, [tile]);
  } catch (error) {
    if (!cancelled.has(id)) answer({ id, error: String(error) });
  } finally {
    cancelled.delete(id);
  }
};
