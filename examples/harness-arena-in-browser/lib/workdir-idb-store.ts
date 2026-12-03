'use client';

const DB_NAME = 'harness-arena-in-browser-workdir';
const DB_VERSION = 1;
const STORE_NAME = 'entries';

export type PersistedWorkDirEntry =
  | {
      readonly sandboxId: string;
      readonly path: string;
      readonly kind: 'file';
      readonly bytes: Uint8Array;
      readonly mode?: number;
    }
  | {
      readonly sandboxId: string;
      readonly path: string;
      readonly kind: 'dir';
      readonly mode?: number;
    };

let dbPromise: Promise<IDBDatabase> | undefined;

function openWorkDirDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable.'));
  }
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {
          keyPath: ['sandboxId', 'path'],
        });
        store.createIndex('bySandbox', 'sandboxId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

export async function loadWorkDirEntries({
  sandboxId,
}: {
  sandboxId: string;
}): Promise<PersistedWorkDirEntry[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openWorkDirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.objectStore(STORE_NAME).index('bySandbox');
    const request = index.getAll(sandboxId);
    request.onsuccess = () =>
      resolve((request.result as PersistedWorkDirEntry[]) ?? []);
    request.onerror = () => reject(request.error);
  });
}

export async function putWorkDirEntry({
  entry,
}: {
  entry: PersistedWorkDirEntry;
}): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openWorkDirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteWorkDirEntry({
  sandboxId,
  path,
}: {
  sandboxId: string;
  path: string;
}): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openWorkDirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete([sandboxId, path]);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearWorkDir({
  sandboxId,
}: {
  sandboxId: string;
}): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openWorkDirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index('bySandbox');
    const cursorRequest = index.openKeyCursor(sandboxId);
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (cursor != null) {
        store.delete(cursor.primaryKey);
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
