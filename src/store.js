/**
 * src/store.js — Encrypted IndexedDB working set
 *
 * Design (security.md rule 3):
 *   - The session key is derived once per unlock and held as a non-extractable CryptoKey
 *     in module-scope memory only.
 *   - Every record in IDB is an LDSK-encrypted blob.  Plaintext never touches IDB.
 *   - Reloading the page clears the in-memory key → disk shows as "inserted, locked".
 *   - "Format" deletes the whole IDB object store.
 *
 * Records stored:
 *   key "meta"   → { label, sealed, sealedDate, drillDate, passphraseSalt }
 *   key "items"  → array of { id, name, type, category, bytes (Uint8Array), mimeType }
 *                  each item blob is re-encrypted individually under the session key.
 *
 * Encryption here uses a fresh IV per write (AES-GCM, 96-bit IV) derived from the same
 * session key — no PBKDF2 needed for in-memory session keys.
 */

const DB_NAME = 'lastdisk-v1';
const DB_VERSION = 1;
const STORE_NAME = 'records';

let _db = null;
// In-memory session key (non-extractable AES-GCM-256 CryptoKey or null)
let _sessionKey = null;

// Subscribers for reactive UI
const _listeners = new Set();

/** Subscribe to store state changes */
export function subscribe(fn) {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

function _notify() {
  // Snapshot: listeners may be removed or added while a subscriber runs
  // (a re-mount re-subscribes). Without the snapshot, a listener added
  // during this loop would itself be called, chaining re-renders.
  for (const fn of [..._listeners]) fn();
}

// ── IndexedDB helpers ──────────────────────────────────────────────────────

async function db() {
  if (_db) return _db;
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => rej(req.error);
    req.onsuccess = () => { _db = req.result; res(_db); };
    req.onupgradeneeded = e => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains(STORE_NAME))
        d.createObjectStore(STORE_NAME);
    };
  });
}

async function idbGet(key) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onerror = () => rej(req.error);
    req.onsuccess = () => res(req.result);
  });
}

async function idbPut(key, value) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).put(value, key);
    req.onerror = () => rej(req.error);
    req.onsuccess = () => res();
  });
}

async function idbDelete(key) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).delete(key);
    req.onerror = () => rej(req.error);
    req.onsuccess = () => res();
  });
}

async function idbClear() {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).clear();
    req.onerror = () => rej(req.error);
    req.onsuccess = () => res();
  });
}

// ── Session-key AES-GCM encrypt / decrypt ──────────────────────────────────

/**
 * Encrypt bytes with the in-memory session key.
 * Returns { iv: Uint8Array(12), ct: Uint8Array }.
 */
async function encryptRecord(plainBytes) {
  if (!_sessionKey) throw new Error('Disk is locked');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    _sessionKey,
    plainBytes
  ));
  return { iv, ct };
}

/**
 * Decrypt { iv, ct } with the in-memory session key.
 * Returns Uint8Array plaintext.
 */
async function decryptRecord({ iv, ct }) {
  if (!_sessionKey) throw new Error('Disk is locked');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    _sessionKey,
    ct
  );
  return new Uint8Array(plain);
}

function encodeJSON(obj) {
  return new TextEncoder().encode(JSON.stringify(obj));
}
function decodeJSON(bytes) {
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ── Public API ─────────────────────────────────────────────────────────────

/**
 * True when a passphrase has been accepted and key is in memory.
 */
export function isUnlocked() {
  return _sessionKey !== null;
}

/**
 * Derive the session key from passphrase + stored salt.
 * Throws if passphrase is wrong (meta record decrypt fails).
 */
export async function unlock(passphrase) {
  // Load salt from IDB
  const rawMeta = await idbGet('meta-salt');
  if (!rawMeta) {
    // Brand new disk — create
    await _initDisk(passphrase);
    _notify();
    return;
  }
  const { salt } = rawMeta;
  const saltBytes = new Uint8Array(salt);
  _sessionKey = await _deriveSessionKey(passphrase, saltBytes);

  // Verify by attempting to decrypt meta
  try {
    const enc = await idbGet('meta');
    if (enc) await decryptRecord(enc);
  } catch {
    _sessionKey = null;
    throw new Error('Wrong passphrase or damaged disk.');
  }
  _notify();
}

async function _deriveSessionKey(passphrase, salt) {
  const raw = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' }, false, ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function _initDisk(passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  _sessionKey = await _deriveSessionKey(passphrase, salt);
  // Store salt in plain (it is not secret; it feeds PBKDF2 for future unlocks)
  await idbPut('meta-salt', { salt: Array.from(salt) });
  // Write initial encrypted meta
  await _writeMeta({ label: '', sealed: false, sealedDate: null, drillDate: null });
}

/** Lock: wipe key from memory */
export function lock() {
  _sessionKey = null;
  _notify();
}

/** True if any disk data exists in IDB (even locked) */
export async function diskExists() {
  const salt = await idbGet('meta-salt');
  return salt != null;
}

// ── Meta (label, sealed, dates) ───────────────────────────────────────────

async function _writeMeta(meta) {
  const enc = await encryptRecord(encodeJSON(meta));
  await idbPut('meta', enc);
}

/** Read meta. Returns null if no disk or locked. */
export async function getMeta() {
  if (!_sessionKey) return null;
  const enc = await idbGet('meta');
  if (!enc) return null;
  return decodeJSON(await decryptRecord(enc));
}

export async function updateMeta(partial) {
  const cur = await getMeta() || {};
  const next = { ...cur, ...partial };
  await _writeMeta(next);
  _notify();
  return next;
}

// ── Items ─────────────────────────────────────────────────────────────────

/** Uint8Array → base64 (no dependency on btoa, works in Node too) */
function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/**
 * Load items array.
 * Returns [] if locked or no items yet.
 * Each item's `data` is returned as a Uint8Array.
 */
export async function getItems() {
  if (!_sessionKey) return [];
  const enc = await idbGet('items');
  if (!enc) return [];
  try {
    const arr = decodeJSON(await decryptRecord(enc));
    return arr.map(it => ({ ...it, data: fromB64(it.data) }));
  } catch { return []; }
}

/**
 * Persist items array (overwrites).
 * Each item: { id, name, type, category, mimeType, data: Uint8Array }
 */
async function _writeItems(items) {
  const serialisable = items.map(it => ({
    ...it,
    data: toB64(it.data instanceof Uint8Array ? it.data : new Uint8Array(it.data)),
  }));
  const enc = await encryptRecord(encodeJSON(serialisable));
  await idbPut('items', enc);
}

export async function addItem(item) {
  if (!_sessionKey) throw new Error('Disk is locked');
  const items = await getItems();
  items.push(item);
  await _writeItems(items);
  _notify();
}

export async function removeItem(id) {
  if (!_sessionKey) throw new Error('Disk is locked');
  const items = await getItems();
  await _writeItems(items.filter(i => i.id !== id));
  _notify();
}

export async function updateItem(id, patch) {
  if (!_sessionKey) throw new Error('Disk is locked');
  const items = await getItems();
  const idx = items.findIndex(i => i.id === id);
  if (idx === -1) throw new Error('Item not found');
  items[idx] = { ...items[idx], ...patch };
  await _writeItems(items);
  _notify();
}

export async function reorderItems(ids) {
  if (!_sessionKey) throw new Error('Disk is locked');
  const items = await getItems();
  const map = Object.fromEntries(items.map(i => [i.id, i]));
  const ordered = ids.map(id => map[id]).filter(Boolean);
  // Append any items not in the ids list
  const rest = items.filter(i => !ids.includes(i.id));
  await _writeItems([...ordered, ...rest]);
  _notify();
}

// ── Format (wipe) ─────────────────────────────────────────────────────────

export async function formatDisk() {
  _sessionKey = null;
  _db = null;
  await idbClear();
  _notify();
}

// ── Demo mode (in-memory only, no IDB, no PBKDF2) ────────────────────────

let _demoMeta = null;
let _demoItems = null;

/**
 * Load a synthetic demo state without touching IndexedDB or doing PBKDF2.
 * Called by demo.js before routing to #disk so mountFloppy sees real data.
 */
export function loadDemoState(meta, items) {
  _demoMeta  = meta;
  _demoItems = items;
  _notify();
}

export function clearDemoState() {
  _demoMeta  = null;
  _demoItems = null;
}

// ── Convenience getState snapshot ─────────────────────────────────────────

export async function getState() {
  // Demo mode: return synthetic state without touching IDB
  if (_demoMeta !== null) {
    return {
      unlocked: true,
      meta: _demoMeta,
      items: _demoItems || [],
    };
  }
  const [meta, items] = await Promise.all([getMeta(), getItems()]);
  return {
    unlocked: isUnlocked(),
    meta: meta || { label: '', sealed: false, sealedDate: null, drillDate: null },
    items: items || [],
  };
}
