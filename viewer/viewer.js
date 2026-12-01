/**
 * viewer.js — LAST DISK self-opening viewer
 *
 * Embedded inline in every LASTDISK.HTM export.
 * No external dependencies.  Works offline from file://.
 * CSP: default-src 'none'; img-src blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'
 *
 * Container location: LDSK data comment immediately before <\/body>,
 * or the element with id="ldsk".
 * Label:              element with id="label".
 */

// ── Initialise label ──────────────────────────────────────────────────────

(function initLabel() {
  try {
    const el = document.getElementById('label');
    if (!el) return;
    const lbl = JSON.parse(el.textContent || '{}');
    const titleEl = document.getElementById('label-title');
    if (titleEl && lbl.title) {
      titleEl.textContent = lbl.title + (lbl.sealedDate ? ' — sealed ' + lbl.sealedDate : '');
    }
  } catch {}
})();

// ── Utilities ─────────────────────────────────────────────────────────────

function esc(s) {
  const d = document.createElement('div');
  d.textContent = String(s);
  return d.innerHTML;
}

function fmtBytes(n) {
  if (n >= 1048576) return (n / 1048576).toFixed(2) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
  return n + ' B';
}

function showError(msg) {
  const el = document.getElementById('error-message');
  if (el) { el.textContent = msg; el.classList.remove('hidden'); }
}

function hideError() {
  const el = document.getElementById('error-message');
  if (el) el.classList.add('hidden');
}

// ── Extract LDSK bytes from document ─────────────────────────────────────

function extractContainer() {
  // Try element with id="ldsk"
  const ldskEl = document.getElementById('ldsk');
  if (ldskEl) {
    const b64 = ldskEl.textContent.trim();
    if (b64) return b64Decode(b64);
  }
  // Try LDSK data comment immediately before the closing body tag.
  // Use escaped forms of \x3C!-- and --\x3E to keep the HTML parser out of
  // "script data escaped" state when this code is embedded in a script element.
  const html = document.documentElement.outerHTML;
  const commentOpen  = '\x3C!--';
  const commentClose = '--\x3E';
  const bodyClose    = '\x3C/body\x3E';
  const re = new RegExp(
    commentOpen  + '\\s*LDSK:data:application\\/octet-stream;base64,([A-Za-z0-9+\\/=]+)\\s*' +
    commentClose + '\\s*' + bodyClose, 'i');
  const m = html.match(re);
  if (m) return b64Decode(m[1]);
  return null;
}

function b64Decode(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// ── Decrypt ───────────────────────────────────────────────────────────────

async function decryptContainer(container, passphrase) {
  if (container.byteLength < 46) throw new Error('Container too short');

  let off = 0;
  const magic = new TextDecoder().decode(container.slice(0, 4));
  if (magic !== 'LDSK') throw new Error('Invalid magic');
  off += 4;

  const version = container[off++];
  if (version !== 1) throw new Error('Unsupported version');

  const kdf = container[off++];
  if (kdf !== 1) throw new Error('Unsupported KDF');

  const iterations = ((container[off] << 24) | (container[off+1] << 16) |
                      (container[off+2] << 8) | container[off+3]) >>> 0;
  off += 4;

  if (iterations < 600_000 || iterations > 10_000_000)
    throw new Error('Invalid iteration count');

  const salt = container.slice(off, off + 16); off += 16;
  const iv   = container.slice(off, off + 12); off += 12;

  const ctLen = ((container[off] << 24) | (container[off+1] << 16) |
                 (container[off+2] << 8) | container[off+3]) >>> 0;
  off += 4;

  const ciphertext = container.slice(off, off + ctLen);
  const header     = container.slice(0, 38);

  const pKey = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' }, false, ['deriveKey']);

  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    pKey, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);

  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: header }, key, ciphertext);

  return new Uint8Array(plain);
}

// ── Unpack archive ────────────────────────────────────────────────────────

async function sha256hex(data) {
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2,'0')).join('');
}

async function unpackArchive(archive) {
  if (archive.byteLength < 4) throw new Error('Archive too short');
  let off = 0;
  const mLen = ((archive[off]<<24)|(archive[off+1]<<16)|(archive[off+2]<<8)|archive[off+3])>>>0;
  off += 4;
  const manifestBytes = archive.slice(off, off + mLen); off += mLen;
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  if (!Array.isArray(manifest)) throw new Error('Bad manifest');

  const files = [];
  for (const entry of manifest) {
    const start = off + entry.offset;
    const data  = archive.slice(start, start + entry.size);
    const hash  = await sha256hex(data);
    if (hash !== entry.sha256) throw new Error(`Hash mismatch: ${entry.name}`);
    files.push({ ...entry, data });
  }
  return { manifest, files };
}

// ── Render items ──────────────────────────────────────────────────────────

function renderFiles(files) {
  const list = document.getElementById('file-list');
  if (!list) return;
  list.innerHTML = '';

  for (const f of files) {
    const item = document.createElement('div');
    item.className = 'file-item';
    const type = f.type || 'binary';

    let body = '';
    if (type === 'image' || f.mimeType?.startsWith('image/')) {
      const mime = f.mimeType || 'image/jpeg';
      const blob = new Blob([f.data], { type: mime });
      const url = URL.createObjectURL(blob);
      body = `<img src="${url}" alt="${esc(f.name)}" style="max-width:100%;height:auto;border-radius:4px;margin-top:.4rem;">`;
    } else if (type === 'pdf' || f.mimeType === 'application/pdf') {
      const blob = new Blob([f.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      body = `<a href="${url}" download="${esc(f.name)}">⬇ Download PDF</a>`;
    } else {
      body = `<pre style="white-space:pre-wrap;font-size:.88rem;background:#f4f4f4;padding:.5rem;border-radius:4px;">${esc(new TextDecoder().decode(f.data))}</pre>`;
    }

    item.innerHTML = `
      <div class="file-name">${esc(f.name)}</div>
      <div class="file-size">${fmtBytes(f.size)} · SHA-256: ${f.sha256.slice(0,16)}…</div>
      ${body}
    `;
    list.appendChild(item);
  }
}

// ── Main decrypt handler ──────────────────────────────────────────────────

async function decryptDisk() {
  hideError();
  const passEl = document.getElementById('passphrase');
  const passphrase = passEl ? passEl.value : '';
  if (!passphrase) { showError('Enter a passphrase.'); return; }

  const btn = document.querySelector('#locked-view button');
  if (btn) { btn.disabled = true; btn.textContent = 'Opening…'; }

  try {
    const container = extractContainer();
    if (!container) throw new Error('Container not found in this file.');

    const archive = await decryptContainer(container, passphrase);
    const { files } = await unpackArchive(archive);

    if (passEl) passEl.value = '';

    // Show contents
    const unlockedDiv = document.getElementById('unlocked-view');
    const lockedDiv   = document.getElementById('locked-view');
    const countEl     = document.getElementById('unlocked-count');
    if (countEl) countEl.textContent = `${files.length} of ${files.length} items opened`;
    renderFiles(files);
    if (lockedDiv)   lockedDiv.classList.add('hidden');
    if (unlockedDiv) unlockedDiv.classList.remove('hidden');
  } catch {
    showError('Wrong passphrase or damaged disk.');
    if (passEl) passEl.value = '';
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Open Disk'; }
  }
}

// ── Event wiring ──────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  const p = document.getElementById('passphrase');
  if (p) p.addEventListener('keydown', e => { if (e.key === 'Enter') decryptDisk(); });

  // Wire open button
  const btn = document.getElementById('open-btn');
  if (btn) btn.addEventListener('click', decryptDisk);
});
