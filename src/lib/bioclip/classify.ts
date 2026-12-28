import {
  BIOCLIP_EMBEDDING_DIM,
  BIOCLIP_LABELS,
  type BioclipLabel,
} from '@/data/bioclip-labels';
import textMatrixUrl from '@/assets/bioclip_text_embeddings.f16.bin?url';
import anzMatrixUrl from '@/assets/bioclip_text_embeddings_anz.f16.bin?url';
import {
  catalogNameOf,
  registerTier2Vocabulary,
  type Prediction,
} from '@/lib/photo-id';

/**
 * Turns an image embedding into ranked species predictions.
 *
 * The label side is precomputed: `bioclip_text_embeddings.f16.bin` holds one
 * L2-normalised row per label, index-aligned with `BIOCLIP_LABELS`. So the text
 * tower never ships, and classification is a matrix multiply.
 *
 * Scoring deliberately mirrors `_predictions` in backend/tools/bioclip_spike.py,
 * including the 100x logit scale before softmax. Diverging here would mean the
 * confidence a user sees is not the confidence the gate was measured against.
 */

/**
 * Imported as an asset, NOT served from public/, so Vite content-hashes the URL.
 *
 * This matters more than it looks. The matrix is cached CacheFirst for a year,
 * and at a stable filename (`/models/bioclip_text_embeddings.f16.bin`) adding a
 * single species would have served every existing user the OLD matrix against
 * the NEW labels file. The length guard below turns that into a thrown error
 * rather than silent mispairing — so the feature would have been dead for up to
 * a year instead of subtly wrong. A content hash makes new content a new URL, so
 * the stale copy is unreachable by construction.
 */

export const TEXT_MATRIX_URL = textMatrixUrl;

/**
 * Australia and New Zealand's own species, as a second pair of files that only
 * readers there load. A label only ever competes for a photo's top 3, so
 * southern names would cost Europe and the US accuracy and a second download of
 * the whole list, and gain them nothing.
 */
export const ANZ_TEXT_MATRIX_URL = anzMatrixUrl;

/** CLIP's logit scale. Same constant as the Python side. */
const LOGIT_SCALE = 100;

/**
 * Decode IEEE-754 half floats to float32.
 *
 * Hand-rolled because `Float16Array` and `DataView.getFloat16` are not available
 * across the browsers this PWA targets. Subnormals and infinities are handled
 * because a silently-wrong decode would corrupt whole label rows, and the
 * failure would look like the model being bad at those species.
 *
 * Every one of the 65,536 halves is decoded once into a table, so each value
 * costs one read: 13x faster than the formula per value, which matters at 6M
 * values on a phone's main thread.
 */
export function decodeFloat16(buffer: ArrayBuffer): Float32Array {
  halfTable ??= Float32Array.from({ length: 65536 }, (_, h) => decodeHalf(h));
  const view = new DataView(buffer);
  const out = new Float32Array(buffer.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = halfTable[view.getUint16(i * 2, true)];
  }
  return out;
}

let halfTable: Float32Array | null = null;

function decodeHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exponent = (h & 0x7c00) >> 10;
  const fraction = h & 0x03ff;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 0x1f) return fraction ? NaN : sign * Infinity;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

let textMatrix: Promise<Float32Array> | null = null;
let textMatrixAnz = false;
/** Rows after `BIOCLIP_LABELS`; empty until a reader in ANZ loads them. */
let anzLabels: readonly BioclipLabel[] = [];

/**
 * Fetch and cache the label matrix: the main list, followed by the Australia
 * and New Zealand list when `anz` is set. Idempotent; safe to call before every
 * identification.
 *
 * The promise is what is cached, not the result, so the page's early start on
 * open and the first photo share one download (11 MB the first time after the
 * list changes). A failure clears it, so the next call tries again.
 */
export function loadTextMatrix(
  fetchImpl: typeof fetch = fetch,
  anz = false
): Promise<Float32Array> {
  if (textMatrix && textMatrixAnz === anz) return textMatrix;
  textMatrixAnz = anz;
  const loading = fetchTextMatrix(fetchImpl, anz).catch(err => {
    if (textMatrix === loading) textMatrix = null;
    throw err;
  });
  textMatrix = loading;
  return loading;
}

async function fetchTextMatrix(
  fetchImpl: typeof fetch,
  anz: boolean
): Promise<Float32Array> {
  // A failed ANZ list fails the load, as the main one does: without it the
  // region's plants would come back named as their nearest European neighbour.
  const [main, extra] = await Promise.all([
    fetchRows(fetchImpl, TEXT_MATRIX_URL, BIOCLIP_LABELS),
    anz
      ? import('@/data/bioclip-labels-anz').then(
          async ({ BIOCLIP_LABELS_ANZ: labels }) => ({
            labels,
            rows: await fetchRows(fetchImpl, ANZ_TEXT_MATRIX_URL, labels),
          })
        )
      : null,
  ]);

  let matrix = main;
  if (extra) {
    anzLabels = extra.labels;
    matrix = new Float32Array(main.length + extra.rows.length);
    matrix.set(main);
    matrix.set(extra.rows, main.length);
  }

  // Tier-2 names are only known from the generated labels files, so registering
  // here keeps the matcher's vocabulary in step with what the model can emit.
  const labels = [...BIOCLIP_LABELS, ...anzLabels];
  registerTier2Vocabulary(
    labels.filter(l => l.kind === 'other').map(l => l.scientificName),
    labels.filter(l => l.kind === 'caution').map(l => l.scientificName)
  );

  return matrix;
}

async function fetchRows(
  fetchImpl: typeof fetch,
  url: string,
  labels: readonly BioclipLabel[]
): Promise<Float32Array> {
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(`label matrix fetch failed: ${response.status}`);
  }
  const decoded = decodeFloat16(await response.arrayBuffer());

  // The matrix and the labels file are joined by ROW INDEX. If they ever drift,
  // every photo is paired with the wrong species name and nothing throws — so
  // refuse rather than serve confident nonsense.
  const expected = labels.length * BIOCLIP_EMBEDDING_DIM;
  if (decoded.length !== expected) {
    throw new Error(
      `label matrix is ${decoded.length} floats, expected ${expected} ` +
        `(${labels.length} labels x ${BIOCLIP_EMBEDDING_DIM}). ` +
        'Regenerate both with bioclip_export.py --stage text-matrix ' +
        '(bioclip_anz.py --stage text-matrix for the ANZ list).'
    );
  }
  return decoded;
}

/** Test seam. */
export function resetTextMatrix(): void {
  textMatrix = null;
  anzLabels = [];
}

/**
 * Combine embeddings from several photos of one specimen into one.
 *
 * Mean, then renormalise. The renormalise is not optional: cosine similarity
 * depends only on direction, and the mean of unit vectors is shorter than one, so
 * without it every score would be scaled down and the softmax would flatten.
 *
 * Measured on the 333 iNaturalist test observations that have two or more photos,
 * paired so the only variable is how many were combined: two photos halved
 * false-edible@1 (1.35% -> 0.68%), took catalog top-1 from 79.5% to 85.4%, and
 * took "a toxic label is somewhere in the top 3" from 97.3% to 100%. A third
 * photo added ~1pp of top-1 and moved nothing else, so the second photo does
 * nearly all the work. Photos within one observation are not guaranteed to be
 * different angles, so that is a floor on what deliberate different views buy.
 */
export function averageEmbeddings(embeddings: Float32Array[]): Float32Array {
  const dim = BIOCLIP_EMBEDDING_DIM;
  if (embeddings.length === 0) {
    throw new Error('no embeddings to average');
  }

  const mean = new Float32Array(dim);
  for (const embedding of embeddings) {
    // A short embedding would otherwise average as implicit zeros and quietly
    // rotate the result toward the first dimensions.
    if (embedding.length !== dim) {
      throw new Error(
        `embedding is ${embedding.length} floats, expected ${dim}`
      );
    }
    for (let i = 0; i < dim; i++) mean[i] += embedding[i];
  }

  let norm = 0;
  for (let i = 0; i < dim; i++) norm += mean[i] * mean[i];
  norm = Math.sqrt(norm);
  // Only reachable if the inputs cancel out exactly. Scoring a zero vector gives
  // every label the same similarity, i.e. an arbitrary top 3 presented as a
  // ranking, so refuse instead.
  if (norm === 0) throw new Error('averaged embedding has zero length');

  for (let i = 0; i < dim; i++) mean[i] /= norm;
  return mean;
}

/**
 * Rank labels for one image embedding.
 *
 * `embedding` must be L2-normalised — the exported ONNX graph normalises its own
 * output, so this holds for anything coming out of the worker.
 */
export function rankPredictions(
  embedding: Float32Array,
  matrix: Float32Array,
  topK = 3
): Prediction[] {
  const dim = BIOCLIP_EMBEDDING_DIM;
  if (embedding.length !== dim) {
    throw new Error(`embedding is ${embedding.length} floats, expected ${dim}`);
  }

  // The rows say which lists were loaded, so a matrix is always read with the
  // names it was built from.
  const labelCount = matrix.length / dim;
  const scores = new Float32Array(labelCount);
  for (let row = 0; row < labelCount; row++) {
    let dot = 0;
    const base = row * dim;
    for (let i = 0; i < dim; i++) dot += matrix[base + i] * embedding[i];
    scores[row] = dot;
  }

  // Softmax over ALL labels, not just the top k — the probability of the best
  // label depends on the whole distribution, and normalising over a truncated
  // set would inflate every confidence shown to the user.
  let max = -Infinity;
  for (let i = 0; i < labelCount; i++) if (scores[i] > max) max = scores[i];
  let sum = 0;
  const exp = new Float64Array(labelCount);
  for (let i = 0; i < labelCount; i++) {
    exp[i] = Math.exp((scores[i] - max) * LOGIT_SCALE);
    sum += exp[i];
  }

  const order = Array.from({ length: labelCount }, (_, i) => i).sort(
    (a, b) => scores[b] - scores[a]
  );

  const top = new Map<string, Prediction>();
  for (const index of order) {
    const { scientificName } = labelAt(index);
    const key = catalogNameOf(scientificName);
    const share = exp[index] / sum;
    const same = top.get(key);
    // Two names for one catalog entry are one answer, holding both shares.
    if (same) same.score += share;
    else if (top.size < topK) top.set(key, { scientificName, score: share });
    // Past here every share is too small to move a number on screen.
    else if (share < 1e-4) break;
  }
  return [...top.values()].sort((a, b) => b.score - a.score);
}

const labelAt = (index: number): BioclipLabel =>
  index < BIOCLIP_LABELS.length
    ? BIOCLIP_LABELS[index]
    : anzLabels[index - BIOCLIP_LABELS.length];
