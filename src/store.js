/**
 * src/store.js - IndexedDB store for encrypted working set
 * 
 * Stores disk state encrypted with derived key.
 * Never stores plaintext or passphrase.
 */

const DB_NAME = 'lastdisk-store';
const DB_VERSION = 1;
const STORE_NAME = 'disk-state';

let db = null;

/**
 * Initialize IndexedDB
 */
export async function initStore() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      db = req.result;
      resolve(db);
    };

    req.onupgradeneeded = (event) => {
      const newDb = event.target.result;
      if (!newDb.objectStoreNames.contains(STORE_NAME)) {
        newDb.createObjectStore(STORE_NAME);
      }
    };
  });
}

/**
 * Save encrypted data to store
 */
export async function saveState(key, data) {
  if (!db) await initStore();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(data, key);

    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve();
  });
}

/**
 * Load encrypted data from store
 */
export async function loadState(key) {
  if (!db) await initStore();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);

    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}

/**
 * Delete all data (format)
 */
export async function clearStore() {
  if (!db) await initStore();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.clear();

    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve();
  });
}
