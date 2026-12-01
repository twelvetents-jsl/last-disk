/**
 * src/ui/drill.js — Drill screen + FORMAT wipe
 *
 * Drill: open an .HTM or .IMG file, decrypt it, verify every sha256,
 *        report "n of n items opened", write last drill date on the label.
 * Format: typed confirmation "FORMAT" then delete IndexedDB store.
 */

import { open, OpenError } from '../lib/crypto.js';
import { unpack } from '../lib/container.js';
import { readFiles } from '../lib/fat12.js';
import { formatDisk, updateMeta, getState, subscribe } from '../store.js';
import { playSeek, playClick } from './sound.js';
import { navigate } from '../main.js';

const GENERIC_ERROR = 'Wrong passphrase or damaged disk.';

// ── Extract LDSK bytes from an HTM or IMG file ────────────────────────────

function extractFromHTM(bytes) {
  const html = new TextDecoder().decode(bytes);
  // The viewer template places the LDSK blob inside:
  //   <script type="application/octet-stream" id="ldsk">BASE64</script>
  // or in older exports as a <!-- LDSK:BASE64 --> comment.
  let match = html.match(/<script[^>]+id="ldsk"[^>]*>([A-Za-z0-9+/=\s]+)<\/script>/i);
  if (match) return base64Decode(match[1].replace(/\s/g, ''));
  match = html.match(/<!--LDSK:([A-Za-z0-9+/=]+)-->/);
  if (match) return base64Decode(match[1]);
  // Try the <!-- LDSK:… --> comment form used in export.js
  match = html.match(/<!--\s*LDSK:([A-Za-z0-9+/=]+)\s*-->/);
  if (match) return base64Decode(match[1]);
  return null;
}

function base64Decode(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function extractFromIMG(bytes) {
  try {
    const files = readFiles(bytes);
    const htm = files.find(f => /\.HTM$/i.test(f.name));
    if (!htm) throw new Error('LASTDISK.HTM not found in image');
    return extractFromHTM(htm.data);
  } catch (err) {
    throw new Error(`IMG read failed: ${err.message}`);
  }
}

// ── Mount ─────────────────────────────────────────────────────────────────

export async function mountDrill(container) {
  // Generation guard: later calls win.
  container._drillGen = (container._drillGen || 0) + 1;
  const myGen = container._drillGen;

  container.innerHTML = '';

  if (!document.getElementById('drill-css')) {
    const s = document.createElement('style');
    s.id = 'drill-css';
    s.textContent = `
.drill-wrap { max-width:560px;margin:0 auto;display:flex;flex-direction:column;gap:var(--space-md); }
.drill-panel { background:var(--color-surface);border:1px solid var(--color-border);border-radius:.5rem;padding:var(--space-lg); }
.drill-panel h2 { margin-top:0; }
.drill-row { display:flex;flex-direction:column;gap:.3rem;margin-bottom:.75rem; }
.drill-row label { font-weight:600;font-size:.9rem; }
.drill-row input[type=password], .drill-row input[type=text] {
  padding:.5rem;border:1px solid var(--color-border);border-radius:.25rem;font-size:1rem;width:100%;
}
.drill-actions { display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.5rem; }
.drill-actions button { flex:1;min-width:120px; }
.drill-result {
  padding:.75rem;border-radius:.25rem;margin-top:.75rem;
  font-size:.95rem;line-height:1.5;
}
.drill-result--ok { background:#e8f8ee;border:1px solid #4a9;color:#1a4a2a; }
.drill-result--error { background:#fee;border:1px solid #c66;color:#600; }
.drill-items { margin-top:.5rem;padding:0 .75rem; }
.drill-items li { padding:.15rem 0; }
.drill-items .ok  { color:#2a7a4a; }
.drill-items .err { color:#c00;font-weight:600; }
.format-wrap { background:#fff4f4;border:1px solid #e88;border-radius:.5rem;padding:var(--space-lg); }
.format-wrap h2 { margin-top:0;color:#c00; }
.format-confirm input { width:100%;font-family:monospace;font-size:1rem; }
.drill-file-label {
  display:inline-block;padding:.4rem .8rem;border:1px solid var(--color-border);
  border-radius:.25rem;cursor:pointer;background:var(--color-surface);
}
.drill-file-label:hover { background:var(--color-accent);color:#fff; }
.drill-status { font-size:.88rem;color:var(--color-text-secondary);min-height:1.2rem; }
    `;
    document.head.appendChild(s);
  }

  const state = await getState();

  const wrap = document.createElement('div');
  wrap.className = 'drill-wrap';

  // ── Drill panel ─────────────────────────────────────────────────────

  const drillPanel = document.createElement('div');
  drillPanel.className = 'drill-panel';
  drillPanel.innerHTML = `
    <h2>🔍 Drill — verify export</h2>
    <p>Open an exported <code>.HTM</code> or <code>.IMG</code> file and verify every item decrypts correctly.</p>

    <div class="drill-row">
      <label class="drill-file-label" for="drill-file">
        📂 Choose .HTM or .IMG file
        <input type="file" id="drill-file" accept=".htm,.html,.img" class="sr-only">
      </label>
      <span id="drill-filename" style="font-size:.85rem;color:var(--color-text-secondary)">No file chosen</span>
    </div>

    <div class="drill-row">
      <label for="drill-pass">Passphrase</label>
      <input id="drill-pass" type="password" autocomplete="current-password" spellcheck="false"
        placeholder="Enter disk passphrase">
    </div>

    <div class="drill-actions">
      <button id="drill-go" class="primary">Run drill</button>
    </div>

    <div id="drill-status" class="drill-status" aria-live="polite"></div>
    <div id="drill-result" role="status" aria-live="polite"></div>
  `;

  let selectedFile = null;

  const fileIn = drillPanel.querySelector('#drill-file');
  const fileNameLabel = drillPanel.querySelector('#drill-filename');
  fileIn.addEventListener('change', () => {
    selectedFile = fileIn.files[0] || null;
    fileNameLabel.textContent = selectedFile ? selectedFile.name : 'No file chosen';
  });

  const passIn = drillPanel.querySelector('#drill-pass');
  const statusEl = drillPanel.querySelector('#drill-status');
  const resultEl = drillPanel.querySelector('#drill-result');
  const btnGo = drillPanel.querySelector('#drill-go');

  btnGo.addEventListener('click', async () => {
    resultEl.innerHTML = '';
    statusEl.textContent = '';

    if (!selectedFile) { statusEl.textContent = 'Choose a file first.'; return; }
    const p = passIn.value;
    if (!p) { statusEl.textContent = 'Enter the passphrase.'; return; }

    statusEl.textContent = 'Reading file…';
    btnGo.disabled = true;
    playSeek();

    try {
      const fileBytes = new Uint8Array(await selectedFile.arrayBuffer());

      // Extract LDSK bytes
      let ldskBytes;
      const name = selectedFile.name.toLowerCase();
      if (name.endsWith('.img')) {
        ldskBytes = extractFromIMG(fileBytes);
      } else {
        ldskBytes = extractFromHTM(fileBytes);
      }
      if (!ldskBytes) throw new Error('Could not locate encrypted container in file.');

      statusEl.textContent = 'Decrypting…';

      let archive;
      try {
        archive = await open(ldskBytes, p);
      } catch {
        throw new Error(GENERIC_ERROR);
      }

      statusEl.textContent = 'Verifying items…';

      let unpacked;
      try {
        unpacked = await unpack(archive);
      } catch (err) {
        throw new Error(GENERIC_ERROR);
      }

      const { manifest, files } = unpacked;
      const total = files.length;

      // Build result list
      // unpack() throws on any SHA-256 mismatch, so reaching here means
      // every file passed verification.
      const ul = document.createElement('ul');
      ul.className = 'drill-items';
      let verified = 0;
      for (const f of files) {
        const li = document.createElement('li');
        li.className = 'ok';
        li.textContent = `✓ ${f.name} (${fmtBytes(f.data.byteLength)})`;
        verified++;
        ul.appendChild(li);
      }

      const allOk = verified === total;
      const resultDiv = document.createElement('div');
      resultDiv.className = `drill-result drill-result--${allOk ? 'ok' : 'error'}`;
      resultDiv.innerHTML = `<strong>${allOk ? '✓' : '✗'} ${verified} of ${total} items opened</strong>`;
      resultDiv.appendChild(ul);
      resultEl.appendChild(resultDiv);

      if (allOk) {
        // Record drill date
        const drillDate = new Date().toISOString().split('T')[0];
        try { await updateMeta({ drillDate }); } catch {}
        playClick();
        statusEl.textContent = `Drill complete — ${drillDate}`;
      } else {
        statusEl.textContent = 'Some items failed verification.';
      }

      passIn.value = '';
    } catch (err) {
      resultEl.innerHTML = `<div class="drill-result drill-result--error">
        <strong>✗ Drill failed</strong><p>${esc(err.message)}</p>
      </div>`;
      statusEl.textContent = '';
      passIn.value = '';
    } finally {
      btnGo.disabled = false;
    }
  });

  passIn.addEventListener('keydown', e => { if (e.key === 'Enter') btnGo.click(); });

  wrap.appendChild(drillPanel);

  // ── Format panel ────────────────────────────────────────────────────

  const fmtWrap = document.createElement('div');
  fmtWrap.className = 'format-wrap';
  fmtWrap.innerHTML = `
    <h2>⚠ Format disk</h2>
    <p>This permanently deletes all items and the working set from this device.
       The exported <code>.HTM</code> and <code>.IMG</code> files are unaffected.</p>
    <div class="format-confirm drill-row">
      <label for="format-confirm">Type <strong>FORMAT</strong> to confirm</label>
      <input id="format-confirm" type="text" placeholder="FORMAT" autocomplete="off" spellcheck="false">
    </div>
    <div class="drill-actions">
      <button id="format-go" class="primary" style="background:#c00;border-color:#c00;" disabled>Format</button>
    </div>
    <div id="format-status" class="drill-status" aria-live="polite"></div>
  `;

  const confirmIn = fmtWrap.querySelector('#format-confirm');
  const fmtBtn = fmtWrap.querySelector('#format-go');
  const fmtStatus = fmtWrap.querySelector('#format-status');

  confirmIn.addEventListener('input', () => {
    fmtBtn.disabled = confirmIn.value !== 'FORMAT';
  });

  fmtBtn.addEventListener('click', async () => {
    if (confirmIn.value !== 'FORMAT') return;
    fmtStatus.textContent = 'Formatting…';
    playSeek();
    try {
      await formatDisk();
      fmtStatus.textContent = 'Disk formatted. All local data erased.';
      playClick();
      setTimeout(() => navigate('disk'), 1500);
    } catch (err) {
      fmtStatus.textContent = `Error: ${err.message}`;
    }
  });

  wrap.appendChild(fmtWrap);
  if (container._drillGen !== myGen) return;
  container.appendChild(wrap);
}

// ── Helpers ───────────────────────────────────────────────────────────────

function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

function fmtBytes(n) {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}
