/**
 * src/ui/open-disk.js — "Open a disk" page (task 13b)
 *
 * Opens a user-picked .HTM or .IMG file locally (no upload, no network),
 * using the same decrypt-and-verify path as the viewer.
 */

import { open } from '../lib/crypto.js';
import { unpack } from '../lib/container.js';
import { readFiles } from '../lib/fat12.js';

const GENERIC_ERROR = 'Wrong passphrase or damaged disk.';

function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function fmtBytes(n) {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function base64Decode(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function extractFromHTM(bytes) {
  const html = new TextDecoder().decode(bytes);
  let m = html.match(/<script[^>]+id="ldsk"[^>]*>([A-Za-z0-9+/=\s]+)<\/script>/i);
  if (m) return base64Decode(m[1].replace(/\s/g, ''));
  m = html.match(/<!--\s*LDSK:([A-Za-z0-9+/=]+)\s*-->/);
  if (m) return base64Decode(m[1]);
  return null;
}

export function extractFromIMG(bytes) {
  const files = readFiles(bytes);
  const htm = files.find(f => /\.HTM$/i.test(f.name));
  if (!htm) throw new Error('LASTDISK.HTM not found in image');
  return extractFromHTM(htm.data);
}

export async function openDiskFile(fileBytes, passphrase) {
  /** Returns { manifest, files } on success; throws Error with a generic message otherwise. */
  const ldsk = (fileBytes[0] === 0xEB || fileBytes[0] === 0xE9)
    ? extractFromIMG(fileBytes)
    : extractFromHTM(fileBytes);
  if (!ldsk) throw new Error('Could not locate encrypted container in file.');

  let archive;
  try {
    archive = await open(ldsk, passphrase);
  } catch {
    throw new Error(GENERIC_ERROR);
  }
  try {
    return await unpack(archive);
  } catch {
    throw new Error(GENERIC_ERROR);
  }
}

export function mountOpenDisk(container) {
  container.innerHTML = '';

  if (!document.getElementById('open-disk-css')) {
    const s = document.createElement('style');
    s.id = 'open-disk-css';
    s.textContent = `
.open-disk-wrap { max-width:560px;margin:0 auto;display:flex;flex-direction:column;gap:var(--space-md); }
.open-disk-panel { background:var(--color-surface);border:1px solid var(--color-border);border-radius:.5rem;padding:var(--space-lg); }
.open-disk-panel h2 { margin-top:0; }
.open-disk-row { display:flex;flex-direction:column;gap:.3rem;margin-bottom:.75rem; }
.open-disk-file-label {
  display:inline-block;padding:.4rem .8rem;border:1px solid var(--color-border);
  border-radius:.25rem;cursor:pointer;background:var(--color-surface);
}
.open-disk-file-label:hover { background:var(--color-accent);color:#fff; }
.open-disk-status { font-size:.88rem;color:var(--color-text-secondary);min-height:1.2rem; }
.open-disk-result { padding:.75rem;border-radius:.25rem;margin-top:.5rem; }
.open-disk-result--ok { background:#e8f8ee;border:1px solid #4a9; }
.open-disk-result--error { background:#fee;border:1px solid #c66; }
.opendisk-items { margin-top:.5rem; }
.opendisk-item { border:1px solid var(--color-border);border-radius:.3rem;padding:.5rem;margin-bottom:.4rem; }
.opendisk-item__name { font-weight:600; }
.opendisk-item img { max-width:100%;height:auto;border-radius:.25rem;margin-top:.4rem; }
.opendisk-item a { color:var(--color-accent); }
.opendisk-item pre { background:var(--color-bg);padding:.5rem;border-radius:.25rem;white-space:pre-wrap;font-size:.88rem; }
    `;
    document.head.appendChild(s);
  }

  const wrap = document.createElement('div');
  wrap.className = 'open-disk-wrap';

  const panel = document.createElement('div');
  panel.className = 'open-disk-panel';
  panel.innerHTML = `
    <h2>📂 Open a disk</h2>
    <p>Choose a <code>.HTM</code> or <code>.IMG</code> file on this device.
       Nothing is uploaded — decryption happens in this browser, offline.</p>

    <div class="open-disk-row">
      <label class="open-disk-file-label" for="open-file">
        Choose .HTM or .IMG
        <input type="file" id="open-file" accept=".htm,.html,.img" class="sr-only">
      </label>
      <span id="open-filename" style="font-size:.85rem;color:var(--color-text-secondary)">No file chosen</span>
    </div>

    <div class="open-disk-row">
      <label for="open-pass">Passphrase</label>
      <input id="open-pass" type="password" autocomplete="current-password" spellcheck="false">
    </div>

    <div class="drill-actions" style="display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.5rem;">
      <button id="open-go" class="primary">Open</button>
    </div>

    <div id="open-status" class="open-disk-status" aria-live="polite"></div>
    <div id="open-result" role="status" aria-live="polite"></div>
  `;

  let fileBytes = null;
  const fileIn = panel.querySelector('#open-file');
  const nameLbl = panel.querySelector('#open-filename');
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    if (f) {
      fileBytes = new Uint8Array(await f.arrayBuffer());
      nameLbl.textContent = f.name;
    } else {
      fileBytes = null;
      nameLbl.textContent = 'No file chosen';
    }
  });

  const passIn = panel.querySelector('#open-pass');
  const statusEl = panel.querySelector('#open-status');
  const resultEl = panel.querySelector('#open-result');
  const btnGo = panel.querySelector('#open-go');

  btnGo.addEventListener('click', async () => {
    resultEl.innerHTML = '';
    if (!fileBytes) { statusEl.textContent = 'Choose a file first.'; return; }
    if (!passIn.value) { statusEl.textContent = 'Enter the passphrase.'; return; }

    statusEl.textContent = 'Opening…';
    btnGo.disabled = true;
    try {
      const { manifest, files } = await openDiskFile(fileBytes, passIn.value);
      statusEl.textContent = `${files.length} item(s) opened.`;

      const okDiv = document.createElement('div');
      okDiv.className = 'open-disk-result open-disk-result--ok';
      okDiv.innerHTML = `<strong>✓ ${files.length} of ${files.length} items opened</strong>`;
      const list = document.createElement('div');
      list.className = 'opendisk-items';

      for (const f of files) {
        const item = document.createElement('div');
        item.className = 'opendisk-item';
        const m = manifest.find(e => e.name === f.name);
        const type = m?.type || f.type || 'binary';
        let body = '';
        if (type === 'image' || f.mimeType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(f.name)) {
          const blob = new Blob([f.data], { type: guessMime(f.name) });
          const url = URL.createObjectURL(blob);
          body = `<img src="${url}" alt="${esc(f.name)}">`;
        } else if (type === 'pdf' || /\.pdf$/i.test(f.name)) {
          const blob = new Blob([f.data], { type: 'application/pdf' });
          const url = URL.createObjectURL(blob);
          body = `<a href="${url}" download="${esc(f.name)}">⬇ Download PDF</a>`;
        } else if (type === 'text' || /\.(txt|md)$/i.test(f.name)) {
          body = `<pre>${esc(new TextDecoder().decode(f.data))}</pre>`;
        } else {
          const blob = new Blob([f.data]);
          const url = URL.createObjectURL(blob);
          body = `<a href="${url}" download="${esc(f.name)}">⬇ Download</a>`;
        }
        item.innerHTML = `
          <div class="opendisk-item__name">${esc(f.name)}
            <span style="font-weight:400;font-size:.8rem;color:var(--color-text-secondary)">(${fmtBytes(f.data.byteLength)})</span>
          </div>
          ${body}
        `;
        list.appendChild(item);
      }
      okDiv.appendChild(list);
      resultEl.appendChild(okDiv);
      passIn.value = '';
    } catch (err) {
      resultEl.innerHTML = `<div class="open-disk-result open-disk-result--error">
        <strong>✗ ${esc(err.message)}</strong>
      </div>`;
      statusEl.textContent = '';
      passIn.value = '';
    } finally {
      btnGo.disabled = false;
    }
  });

  passIn.addEventListener('keydown', e => { if (e.key === 'Enter') btnGo.click(); });

  wrap.appendChild(panel);
  container.appendChild(panel);
}

function guessMime(name) {
  if (/\.png$/i.test(name)) return 'image/png';
  if (/\.gif$/i.test(name)) return 'image/gif';
  if (/\.webp$/i.test(name)) return 'image/webp';
  if (/\.svg$/i.test(name)) return 'image/svg+xml';
  return 'image/jpeg';
}
