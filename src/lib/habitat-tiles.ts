import type { AddProtocolAction } from 'maplibre-gl';
import type { HabitatPalette } from '@/lib/habitat-painter';
import type { HabitatRequest, HabitatResponse } from '@/workers/habitat.worker';
import habitatWorkerUrl from '@/workers/habitat.worker.ts?worker&url';

let worker: Worker | undefined;
let lastId = 0;
const waiting = new Map<number, (response: HabitatResponse) => void>();

function painter(): Worker {
  if (worker) return worker;
  worker = new Worker(habitatWorkerUrl, { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<HabitatResponse>) => {
    waiting.get(data.id)?.(data);
    waiting.delete(data.id);
  };
  // A worker that never started answers nobody: fail what waits, start anew next time.
  worker.onerror = () => {
    worker = undefined;
    for (const [id, settle] of waiting)
      settle({ id, error: 'the habitat painter stopped' });
    waiting.clear();
  };
  return worker;
}

/** MapLibre's handler for `habitat://<palette>/<z>/<x>/<y>/<file url>`. */
export const habitatProtocol: AddProtocolAction = ({ url }, { signal }) =>
  new Promise((resolve, reject) => {
    const [, palette, z, x, y, file] =
      /^habitat:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)\/(.+)$/.exec(url) ?? [];
    if (!file) return reject(new Error(`not a habitat tile: ${url}`));
    const id = ++lastId;
    waiting.set(id, response => {
      if ('error' in response) reject(new Error(response.error));
      // Nothing grows here: an empty answer is a clear tile.
      else resolve({ data: response.tile ?? new ArrayBuffer(0) });
    });
    signal.addEventListener('abort', () => {
      if (!waiting.delete(id)) return;
      painter().postMessage({ id, cancel: true } satisfies HabitatRequest);
      reject(new DOMException('Aborted', 'AbortError'));
    });
    painter().postMessage({
      id,
      url: file,
      z: Number(z),
      x: Number(x),
      y: Number(y),
      palette: palette as HabitatPalette,
    } satisfies HabitatRequest);
  });
