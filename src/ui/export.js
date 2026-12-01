/**
 * src/ui/export.js — Export screen: LASTDISK.HTM, LASTDISK.IMG, README.TXT,
 * copy-places list, printable label card, export date on the label.
 *
 * Also exports the pure export helpers (exportDisk, validateExport, …) used
 * by tests and by the demo builder.
 */

import { seal } from '../lib/crypto.js';
import { pack } from '../lib/container.js';
import { format, writeFiles } from '../lib/fat12.js';
import { VIEWER_TEMPLATE } from '../generated/viewer-template.js';
import { getState, updateMeta, lock, unlock, isUnlocked, subscribe } from '../store.js';
import { playSeek, playClick } from './sound.js';
import { navigate } from '../main.js';

// ── Pure helpers (tested in test/ui/export.test.js) ──────────────────────

export async function exportDisk(params) {
  const { items, familyName, passphrase, labelMeta, viewerTemplate } = params;

  const files = items.map(it => ({
    name: it.name,
    type: it.type || 'binary',
    mimeType: it.mimeType,
    data: it.data instanceof Uint8Array ? it.data : new TextEncoder().encode(it.data),
  }));

  const archive = await pack(files);
  const container = await seal(archive, passphrase);

  // Base64 without btoa spread limits (chunked)
  let base64Container = '';
  const CH = 0x8000;
  for (let i = 0; i < container.length; i += CH) {
    base64Container += btoa(String.fromCharCode(...container.subarray(i, i + CH)));
  }

  const label = createLabel(familyName, labelMeta);
  const htm = createHTM(base64Container, label, viewerTemplate || VIEWER_TEMPLATE);
  const readme = createReadme();
  const img = createFAT12Image(htm, readme);

  return { htm, img, readme, label };
}

function createHTM(base64Container, label, viewerTemplate) {
  const labelJson = JSON.stringify(label || {});
  const labelElement = `<script type="application/json" id="label">${labelJson}<\/script>`;

  // Replace the unique placeholder that build-viewer.mjs leaves in the template.
  // This placeholder occurs exactly once and never appears inside the viewer JS code.
  let htm = viewerTemplate.replace('%%LABEL_JSON_ELEMENT%%', labelElement);

  // Append the LDSK data comment immediately before </body>.
  // The viewer's extractContainer() finds it with a regex built from \x3C!-- / --\x3E
  // fragments so no literal HTML comment token appears inside the <script> block.
  htm = htm.replace(
    '<\/body>',
    `\x3C!-- LDSK:data:application/octet-stream;base64,${base64Container} --\x3E\n<\/body>`
  );
  return new TextEncoder().encode(htm);
}

function createFAT12Image(htm, readme) {
  let disk = format();
  disk = writeFiles(disk, [
    { name: 'LASTDISK.HTM', data: htm },
    { name: 'README.TXT', data: readme },
  ]);
  return disk;
}

function createReadme() {
  const text = `LAST DISK - Emergency Documents
================================

This disk holds encrypted family documents.

TO OPEN:
1. Open LASTDISK.HTM in any web browser
2. Enter the passphrase
3. All documents are verified with SHA-256

Encrypted with AES-256-GCM, PBKDF2 600,000 iterations.
No network required. No recovery: if the passphrase
is lost, the disk cannot be opened by anyone.

Open a disk online: see the hosted "Open a disk" page.
`;
  return new TextEncoder().encode(text);
}

function createLabel(familyName, labelMeta = {}) {
  const dateStr = new Date().toISOString().split('T')[0];
  return {
    title: `LAST DISK — ${familyName || 'Family'}`,
    sealedDate: dateStr,
    drillDate: labelMeta.drillDate || null,
    fileName: `LASTDISK-${dateStr}.IMG`,
    ...labelMeta,
    title: `LAST DISK — ${familyName || labelMeta?.label || 'Family'}`,
    sealedDate: dateStr,
  };
}

export function validateExport(params) {
  const errors = [];
  if (!params.items || params.items.length === 0) errors.push('No items to export');
  if (!params.passphrase || params.passphrase.length < 8) errors.push('Passphrase must be at least 8 characters');
  if (!params.familyName || params.familyName.trim().length === 0) errors.push('Family name is required');
  return { valid: errors.length === 0, errors };
}

export function calculateExportSize(items) {
  const archiveBytes = items.reduce((sum, item) => {
    const size = item.data instanceof Uint8Array
      ? item.data.byteLength
      : new TextEncoder().encode(item.data).byteLength;
    return sum + size + 100;
  }, 0);
  const containerBytes = Math.round(archiveBytes * 1.01);
  return { archiveBytes, containerBytes, imgBytes: 1_474_560 };
}

export function downloadFile(data, filename) {
  const blob = new Blob([data], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ── Screen ────────────────────────────────────────────────────────────────

const COPY_PLACES = [
  { id: 'email',    label: 'Your email (send it to yourself as an attachment)' },
  { id: 'relative', label: 'A family member or friend' },
  { id: 'usb',      label: 'A USB key in the go-bag' },
  { id: 'cloud',    label: 'A cloud drive' },
  { id: 'safe',     label: 'A fireproof safe or bank deposit box' },
];

export async function mountExport(container) {
  container.innerHTML = '';

  if (!document.getElementById('export-css')) {
    const s = document.createElement('style');
    s.id = 'export-css';
    s.textContent = `
.export-wrap { max-width:640px;margin:0 auto;display:flex;flex-direction:column;gap:var(--space-md); }
.export-panel { background:var(--color-surface);border:1px solid var(--color-border);border-radius:.5rem;padding:var(--space-lg); }
.export-panel h2 { margin-top:0; }
.export-row { display:flex;flex-direction:column;gap:.3rem;margin-bottom:.75rem; }
.export-row label { font-weight:600;font-size:.9rem; }
.export-actions { display:flex;gap:.5rem;flex-wrap:wrap; }
.export-actions button { flex:1;min-width:140px; }
.export-status { font-size:.88rem;color:var(--color-text-secondary);min-height:1.2rem; }
.copy-places { list-style:none;padding:0;margin:.5rem 0; }
.copy-places li { display:flex;align-items:center;gap:.5rem;padding:.2rem 0; }
.copy-places input[type=checkbox] { width:1.1rem;height:1.1rem; }
.label-card {
  background:#fff;border:2px dashed #888;border-radius:.5rem;padding:var(--space-lg);
  font-family:Georgia,'Times New Roman',serif;max-width:420px;margin:0 auto;
}
.label-card h3 { margin:0 0 .5rem;font-size:1.1rem;letter-spacing:.05em; }
.label-card table { width:100%;border-collapse:collapse;font-size:.9rem; }
.label-card td { padding:.2rem 0;vertical-align:top; }
.label-card td:first-child { font-weight:600;white-space:nowrap;padding-right:.75rem; }
.label-card .hint { font-style:italic; }
@media print {
  body * { visibility:hidden; }
  .label-card, .label-card * { visibility:visible; }
  .label-card { position:absolute;left:0;top:0;border:2px solid #000; }
}
    `;
    document.head.appendChild(s);
  }

  const state = await getState();
  const unlocked = state.unlocked;
  const sealed = state.meta.sealed;
  const items = state.items;
  const familyName = state.meta.label || 'Family';

  const wrap = document.createElement('div');
  wrap.className = 'export-wrap';

  // ── Export panel ───────────────────────────────────────────────────

  const panel = document.createElement('div');
  panel.className = 'export-panel';

  const statusEl = document.createElement('div');
  statusEl.className = 'export-status';
  statusEl.setAttribute('aria-live', 'polite');

  if (!unlocked || !sealed) {
    panel.innerHTML = `
      <h2>Export</h2>
      <p>Seal the disk before exporting. The exported files are encrypted
         copies that can be opened in any browser.</p>`;
    const btn = document.createElement('button');
    btn.className = 'primary';
    btn.textContent = 'Go to Seal';
    btn.addEventListener('click', () => navigate('seal'));
    panel.appendChild(btn);
    if (items.length === 0) {
      statusEl.textContent = 'No items on the disk yet — add items first.';
    }
    panel.appendChild(statusEl);
    wrap.appendChild(panel);
    container.appendChild(wrap);
    return;
  }

  panel.innerHTML = `
    <h2>Export</h2>
    <p>Confirm the passphrase to seal an export copy.
       Items on disk: <strong>${items.length}</strong> ·
       Content: <strong>${fmtBytes(items.reduce((s, it) => s + (it.data?.length || 0), 0))}</strong></p>

    <div class="export-row">
      <label for="exp-pass">Passphrase (confirm)</label>
      <input id="exp-pass" type="password" autocomplete="current-password" spellcheck="false">
    </div>

    <h3>Where will you keep copies?</h3>
    <ul class="copy-places">
      ${COPY_PLACES.map(p => `
        <li>
          <input type="checkbox" id="place-${p.id}" aria-label="${p.label}">
          <label for="place-${p.id}">${p.label}</label>
        </li>`).join('')}
    </ul>

    <div class="export-actions">
      <button id="exp-htm" class="primary" disabled>⬇ LASTDISK.HTM</button>
      <button id="exp-img" disabled>⬇ LASTDISK.IMG</button>
      <button id="exp-print" disabled>🖨 Print label card</button>
    </div>
  `;
  panel.appendChild(statusEl);

  const passIn = panel.querySelector('#exp-pass');
  const btnHtm = panel.querySelector('#exp-htm');
  const btnImg = panel.querySelector('#exp-img');
  const btnPrint = panel.querySelector('#exp-print');

  passIn.addEventListener('input', () => {
    const has = passIn.value.length > 0;
    btnHtm.disabled = btnImg.disabled = btnPrint.disabled = !has;
  });
  passIn.addEventListener('keydown', e => { if (e.key === 'Enter') btnHtm.click(); });

  const selectedPlaces = () =>
    COPY_PLACES.filter(p => panel.querySelector(`#place-${p.id}`).checked)
      .map(p => p.label);

  async function doExport() {
    statusEl.textContent = 'Sealing export… (this takes a moment)';
    playSeek();
    const passphrase = passIn.value;
    passIn.value = '';
    btnHtm.disabled = btnImg.disabled = btnPrint.disabled = true;

    try {
      // Verify the passphrase against the working set before exporting
      lock();
      await unlock(passphrase);

      const meta = state.meta;
      const result = await exportDisk({
        items,
        familyName,
        passphrase,
        labelMeta: {
          drillDate: meta.drillDate,
          copiesKept: selectedPlaces(),
          label: familyName,
        },
      });

      // Record export date on the label
      const exportDate = new Date().toISOString().split('T')[0];
      await updateMeta({ sealedDate: exportDate });

      statusEl.textContent = 'Export ready. Use the buttons below to download.';
      btnHtm.disabled = btnImg.disabled = btnPrint.disabled = false;
      playClick();

      btnHtm.onclick = () => downloadFile(result.htm, 'LASTDISK.HTM');
      btnImg.onclick = () => downloadFile(result.img, 'LASTDISK.IMG');
      btnPrint.onclick = () => { buildLabelCard(result, familyName, selectedPlaces()); window.print(); };

      // Keep the passphrase out of memory
      passIn.blur();

      return result;
    } catch (err) {
      statusEl.textContent = 'Wrong passphrase or damaged disk.';
      btnHtm.disabled = btnImg.disabled = btnPrint.disabled = true;
      return null;
    }
  }

  btnHtm.addEventListener('click', doExport, { once: true });

  wrap.appendChild(panel);

  // ── Label card (hidden until export) ────────────────────────────────

  const cardHolder = document.createElement('div');
  cardHolder.id = 'label-card-holder';
  wrap.appendChild(cardHolder);

  container.appendChild(wrap);
}

function buildLabelCard(result, familyName, places) {
  const holder = document.getElementById('label-card-holder');
  if (!holder) return;
  const label = result.label;
  holder.innerHTML = `
    <div class="label-card" role="region" aria-label="Printable label card">
      <h3>LAST DISK</h3>
      <table>
        <tr><td>Disk label</td><td>${esc(familyName || label.title)}</td></tr>
        <tr><td>Sealed</td><td>${label.sealedDate}</td></tr>
        ${label.drillDate ? `<tr><td>Last drill</td><td>${label.drillDate}</td></tr>` : ''}
        <tr><td>Copies kept</td><td>${places.length ? places.map(esc).join('<br>') : '(not recorded)'}</td></tr>
        <tr><td>Hint</td><td class="hint">(write your passphrase hint here by hand — never the passphrase itself)</td></tr>
        <tr><td>Open a disk</td><td>Open LASTDISK.HTM in any browser, or the hosted “Open a disk” page</td></tr>
      </table>
    </div>`;
}

function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function fmtBytes(n) {
  if (n >= 1048576) return (n / 1048576).toFixed(2) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
  return n + ' B';
}
