/**
 * Quota-safe persistence layer combining:
 * 1. Synchronous in-memory cache mirror for instant UI reads
 * 2. localStorage for small datasets (< 2 MB JSON)
 * 3. IndexedDB (`arden_erp_cache_db`) for large datasets (e.g. 500 customers / 10,000 orders)
 *    that exceed browser localStorage ~5MB quota!
 */

const DB_NAME = 'arden_erp_cache_db';
const DB_VERSION = 1;
const STORE_NAME = 'collections';
const IDB_MARKER = '__IDB_STORED__';
const LOCAL_STORAGE_SAFE_LIMIT = 1_800_000; // ~1.8MB UTF-16 safety threshold per key

const memoryMirror = new Map<string, any>();

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined';
  } catch {
    return false;
  }
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openCacheDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function idbGet<T = any>(key: string): Promise<T | undefined> {
  const db = await openCacheDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export async function idbSet(key: string, value: any): Promise<boolean> {
  const db = await openCacheDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbDelete(key: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Checks whether a cache key has been initialized (either in memory, localStorage, or IndexedDB marker).
 */
export function hasCollectionCache(key: string): boolean {
  if (memoryMirror.has(key)) return true;
  if (hasLocalStorage()) {
    try {
      return localStorage.getItem(key) !== null;
    } catch {}
  }
  return false;
}

/**
 * Synchronous read from memory mirror or localStorage.
 * If stored only in IndexedDB (for large 10k datasets), hydrateFromIndexedDb() populates memoryMirror on boot.
 */
export function getCollectionCacheSync<T>(key: string): T | null {
  if (memoryMirror.has(key)) {
    return memoryMirror.get(key) as T;
  }
  if (hasLocalStorage()) {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null && raw !== IDB_MARKER) {
        const parsed = JSON.parse(raw) as T;
        memoryMirror.set(key, parsed);
        return parsed;
      }
    } catch {}
  }
  return null;
}

/**
 * Quota-safe write:
 * - Always stores synchronously in memoryMirror so immediate reads never fail
 * - Writes to localStorage when payload < 1.8MB; if larger, puts marker in localStorage & persists full array to IndexedDB
 * - Always mirrors to IndexedDB asynchronously when available
 */
export function setCollectionCache<T>(key: string, value: T): void {
  memoryMirror.set(key, value);

  if (hasLocalStorage()) {
    try {
      const serialized = JSON.stringify(value);
      if (serialized.length <= LOCAL_STORAGE_SAFE_LIMIT) {
        localStorage.setItem(key, serialized);
      } else {
        localStorage.setItem(key, IDB_MARKER);
      }
    } catch {
      // Fallback on QuotaExceededError: mark in localStorage & rely on IndexedDB
      try {
        localStorage.setItem(key, IDB_MARKER);
      } catch {}
    }
  }

  void idbSet(key, value);
}

/**
 * Loads specified collection keys from IndexedDB into the synchronous memoryMirror.
 * Should be awaited on app startup so large (10,000+ row) caches survive full browser reload.
 */
export async function hydrateCachesFromIndexedDb(keys: string[]): Promise<Record<string, any>> {
  const loaded: Record<string, any> = {};
  for (const key of keys) {
    const existingSync = getCollectionCacheSync(key);
    const rawMarker = hasLocalStorage() ? localStorage.getItem(key) : null;
    if (existingSync === null || rawMarker === IDB_MARKER) {
      const idbVal = await idbGet(key);
      if (idbVal !== undefined && idbVal !== null) {
        memoryMirror.set(key, idbVal);
        loaded[key] = idbVal;
      } else if (existingSync !== null) {
        loaded[key] = existingSync;
      }
    } else {
      loaded[key] = existingSync;
    }
  }
  return loaded;
}

export function clearMemoryMirrorKey(key: string): void {
  memoryMirror.delete(key);
  if (hasLocalStorage()) {
    try {
      localStorage.removeItem(key);
    } catch {}
  }
  void idbDelete(key);
}
