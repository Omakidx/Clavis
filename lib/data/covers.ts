import { notifyDataChanged } from './channel';
import {
  STORE,
  getAll,
  isLive,
  request,
  transact,
  type LocalCover,
  type LocalDocument,
} from './db';

/**
 * PDF cover thumbnails: a small first-page image per document, kept on this device only. The
 * `covers` store is not one of the synced stores, so no push, pull, export or sign-in merge ever
 * reads it; it is deleted with its document, on sign-out without a copy, and by Clear all data
 * (which deletes the whole database).
 */

/** A cover larger than this is not worth keeping (the reader aims for well under 25 KB). */
export const MAX_COVER_BYTES = 64 * 1024;

export type CoverInput = Pick<LocalCover, 'blob' | 'width' | 'height'>;

/** Whether a cover is stored for the document. */
export async function hasCover(fingerprint: string): Promise<boolean> {
  const count = await transact([STORE.covers], 'readonly', (tx) =>
    request(tx.objectStore(STORE.covers).count(fingerprint)),
  );
  return count > 0;
}

/** Every stored cover. */
export async function listCovers(): Promise<LocalCover[]> {
  return transact([STORE.covers], 'readonly', (tx) =>
    getAll<LocalCover>(tx.objectStore(STORE.covers)),
  );
}

/**
 * Keep a cover for a document that exists. Nothing is written for a document the library does not
 * know (it may have been deleted while the cover was drawn) or for an oversized image. True if written.
 */
export async function putCover(
  fingerprint: string,
  input: CoverInput,
  now: () => number = Date.now,
): Promise<boolean> {
  if (input.blob.size === 0 || input.blob.size > MAX_COVER_BYTES) return false;
  const wrote = await transact([STORE.documents, STORE.covers], 'readwrite', async (tx) => {
    const document = await request<LocalDocument | undefined>(
      tx.objectStore(STORE.documents).get(fingerprint),
    );
    if (document === undefined || !isLive(document)) return false;
    const cover: LocalCover = { fingerprint, ...input, createdAt: now() };
    await request(tx.objectStore(STORE.covers).put(cover));
    return true;
  });
  if (wrote) notifyDataChanged(['covers']);
  return wrote;
}

/**
 * Delete covers whose document is gone (another device deleted it and a pull removed the record).
 * Best effort housekeeping; returns how many were removed.
 */
export async function pruneCovers(): Promise<number> {
  const removed = await transact([STORE.documents, STORE.covers], 'readwrite', async (tx) => {
    const documents = await getAll<LocalDocument>(tx.objectStore(STORE.documents));
    const live = new Set(documents.filter(isLive).map((doc) => doc.fingerprint));
    const covers = tx.objectStore(STORE.covers);
    let count = 0;
    for (const cover of await getAll<LocalCover>(covers)) {
      if (live.has(cover.fingerprint)) continue;
      await request(covers.delete(cover.fingerprint));
      count += 1;
    }
    return count;
  });
  if (removed > 0) notifyDataChanged(['covers']);
  return removed;
}
