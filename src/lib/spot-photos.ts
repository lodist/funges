/**
 * The photos of the visitor's own spots, on the device like the spots
 * themselves (src/lib/spots.ts), but in IndexedDB: localStorage has no room for
 * pictures.
 */
import { drawPhoto } from '@/lib/bioclip/imagePrep';

const DB_NAME = 'funges-spots';
const STORE = 'photos';
/** Enough to recognise a place full screen, at about a tenth of the bytes. */
const LONG_EDGE = 1280;

interface StoredPhoto {
  id: string;
  type: string;
  /** Not a Blob: some iPhones refuse to store one. */
  bytes: ArrayBuffer;
}

/** The photo as this app keeps it: smaller, upright, and drawn anew, which
 *  leaves behind the position and whatever else the camera wrote into it.
 *  Rejects when it cannot be read. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const { canvas } = await drawPhoto(file, LONG_EDGE);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Photo not encoded'))),
      'image/jpeg',
      0.8
    )
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** One transaction, on a connection of its own: iPhones drop an open one while
 *  the camera is in front. Settles once the change is on the disk. */
async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** Keep a photo. Rejects when the browser has no room or no storage. */
export async function putPhoto(id: string, photo: Blob): Promise<void> {
  const bytes = await photo.arrayBuffer();
  const stored: StoredPhoto = { id, type: photo.type, bytes };
  await run('readwrite', store => store.put(stored));
}

export async function readPhoto(id: string): Promise<Blob | null> {
  const stored = await run<StoredPhoto | undefined>('readonly', store =>
    store.get(id)
  );
  return stored ? new Blob([stored.bytes], { type: stored.type }) : null;
}

/** Never rejects: a photo left behind takes room, nothing else. */
export async function removePhotos(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await run('readwrite', store => ids.forEach(id => store.delete(id))).catch(
    () => {}
  );
}

/** A photo as text, for the backup file. */
export const photoToText = (photo: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(photo);
  });

/** And back; null for anything that is not a photo. */
export function photoFromText(text: unknown): Blob | null {
  if (typeof text !== 'string') return null;
  const [head, data = ''] = text.split(',', 2);
  const type = /^data:(image\/(?:jpeg|png|webp));base64$/.exec(head)?.[1];
  if (!type) return null;
  try {
    const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
    return bytes.length ? new Blob([bytes], { type }) : null;
  } catch {
    return null; // not base64
  }
}
