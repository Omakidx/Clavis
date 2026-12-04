import { beforeEach, describe, expect, it } from 'vitest';
import { DB_NAME, DB_VERSION, STORE, closeDb, deleteDatabase, openDb } from '../../../lib/data/db';
import {
  MAX_COVER_BYTES,
  hasCover,
  listCovers,
  pruneCovers,
  putCover,
} from '../../../lib/data/covers';
import { deleteDocument, saveProgress } from '../../../lib/data/documents';
import { wipeLocal } from '../../../lib/sync/store';
import { clearClavisStorage } from '../../../lib/storage';
import { MemoryArea } from '../storage/memory-area';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const out = { signedIn: () => Promise.resolve(false) };
const image = (bytes = 100) => ({
  blob: new Blob([new Uint8Array(bytes)]),
  width: 240,
  height: 320,
});
const read = (fingerprint: string) =>
  saveProgress(
    fingerprint,
    { title: 'Doc', pageCount: 3, fileBytes: 10, lastPage: 1, pageOffset: 0 },
    out,
  );

beforeEach(async () => {
  await deleteDatabase().catch(() => undefined);
});

describe('PDF covers (device-only)', () => {
  it('keeps a cover only for a document the library knows, and only a small one', async () => {
    expect(await putCover(A, image())).toBe(false); // no document yet
    await read(A);
    expect(await putCover(A, image(MAX_COVER_BYTES + 1))).toBe(false);
    expect(await putCover(A, image(0))).toBe(false);
    expect(await hasCover(A)).toBe(false);
    expect(await putCover(A, image(), () => 5)).toBe(true);
    expect(await hasCover(A)).toBe(true);
    const [cover] = await listCovers();
    expect(cover).toMatchObject({ fingerprint: A, width: 240, height: 320, createdAt: 5 });
    expect(cover?.blob.size).toBe(100);
  });

  it('is deleted with its document, signed out and signed in', async () => {
    await read(A);
    await read(B);
    await putCover(A, image());
    await putCover(B, image());
    await deleteDocument(A, out);
    expect((await listCovers()).map((c) => c.fingerprint)).toEqual([B]);
    await deleteDocument(B, { signedIn: () => Promise.resolve(true) });
    expect(await listCovers()).toEqual([]);
  });

  it('prunes covers whose document is gone', async () => {
    await read(A);
    await putCover(A, image());
    // The document vanished without deleteDocument (a pull applied another device's delete).
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE.documents], 'readwrite');
      tx.objectStore(STORE.documents).delete(A);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    expect(await pruneCovers()).toBe(1);
    expect(await listCovers()).toEqual([]);
    expect(await pruneCovers()).toBe(0);
  });

  it('goes with signing out without a copy', async () => {
    await read(A);
    await putCover(A, image());
    await wipeLocal();
    expect(await listCovers()).toEqual([]);
  });

  it('goes with Clear all data (the whole database is deleted)', async () => {
    await read(A);
    await putCover(A, image());
    await clearClavisStorage([new MemoryArea()]);
    expect(await listCovers()).toEqual([]);
    expect(await hasCover(A)).toBe(false);
  });

  it('upgrades a version 1 database without touching its records', async () => {
    await closeDb();
    await deleteDatabase().catch(() => undefined);
    // A database as the first release created it: version 1, no covers store.
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        db.createObjectStore('words', { keyPath: 'wordKey' }).createIndex('byCreated', 'createdAt');
        db.objectStoreNames.contains('words');
        const documents = db.createObjectStore('documents', { keyPath: 'fingerprint' });
        documents.createIndex('byRecent', 'clientModifiedAt');
        documents.createIndex('byDirty', 'dirty');
        db.createObjectStore('chat', { keyPath: 'id' });
        db.createObjectStore('highlights', { keyPath: 'id' });
        db.createObjectStore('fileHandoff', { keyPath: 'fingerprint' });
        documents.put({ fingerprint: A, title: 'Old', clientModifiedAt: 1, deleted: 0 });
      };
      open.onsuccess = () => {
        open.result.close();
        resolve();
      };
      open.onerror = () => reject(open.error);
    });
    expect(DB_VERSION).toBeGreaterThanOrEqual(2);
    const db = await openDb();
    expect([...db.objectStoreNames]).toContain(STORE.covers);
    const kept = await new Promise<unknown>((resolve, reject) => {
      const request = db.transaction(['documents']).objectStore('documents').get(A);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    expect(kept).toMatchObject({ fingerprint: A, title: 'Old' });
    expect(await listCovers()).toEqual([]);
  });
});
