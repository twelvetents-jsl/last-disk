/**
 * src/ui/floppy.js — SVG 3.5-inch floppy disk UI
 *
 * Renders:
 *  - Slate-blue body (#2b3a55)
 *  - Aluminium shutter (#c9ccd1) that slides open when unsealed
 *  - Cream label (#f3ead2) with editable text (family name, sealed date, drill date)
 *  - Write-protect tab: slides into corner when sealed, shows "PROTECTED"
 *  - Capacity ring: 2,880 sector tick marks, lit in write order
 *  - Budget breakdown popover (boot sector, FATs, root dir, viewer, encoding, content)
 *
 * Re-exports mountFloppy(container) for use by main.js.
 */

import {
  DISK_SIZE, SECTOR_SIZE, TOTAL_SECTORS,
  BOOT_SECTORS, FAT_COUNT, FAT_SECTORS_PER_FAT, FAT_SECTORS_TOTAL,
  ROOT_DIR_SECTORS, DATA_AREA_SECTORS, DATA_AREA_BYTES,
  BOOT_BYTES, FAT_BYTES, ROOT_DIR_BYTES, FILESYSTEM_OVERHEAD,
  budgetBreakdown,
} from '../lib/geometry.js';
import { VIEWER_TEMPLATE } from '../generated/viewer-template.js';
import { getState, updateMeta, subscribe, isUnlocked, diskExists } from '../store.js';
import { navigate } from '../main.js';

const NS = 'http://www.w3.org/2000/svg';

// SVG viewport constants (units = internal SVG units, not px)
const W = 320, H = 380;
const BODY_X = 20, BODY_Y = 20, BODY_W = 280, BODY_H = 340;
const CORNER_R = 18;

// Layout follows a real 3.5" disk: metal shutter on the top edge, hub in the
// body, label on the lower part, write-protect slider and density hole at the
// bottom corners.

// Label area (bottom)
const LABEL_X = 52, LABEL_Y = 256, LABEL_W = 216, LABEL_H = 96;

// Shutter (top edge, centred) and its window
const SHUTTER_W = 150, SHUTTER_H = 98, SHUTTER_X = (W - SHUTTER_W) / 2, SHUTTER_Y = BODY_Y;
const WINDOW_X = SHUTTER_X + 84, WINDOW_Y = SHUTTER_Y + 16, WINDOW_W = 30, WINDOW_H = 64;

// Hub / capacity ring centre
const HUB_CX = W / 2, HUB_CY = 186, HUB_R = 28;
const RING_R = 56; // ring radius for sector ticks

// Write-protect slider (bottom-left corner): it slides down to cover the hole when sealed
const TAB_SIZE = 16;
const TAB_OPEN_X = BODY_X + 8, TAB_OPEN_Y = BODY_Y + BODY_H - 46;
const TAB_SEALED_X = TAB_OPEN_X, TAB_SEALED_Y = BODY_Y + BODY_H - 30;
// Density hole (bottom-right corner)
const HD_X = BODY_X + BODY_W - 24, HD_Y = BODY_Y + BODY_H - 30, HD_SIZE = 14;

// ── SVG helpers ──────────────────────────────────────────────────────────

function el(tag, attrs = {}, text = null) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== null) e.textContent = text;
  return e;
}

/** Build a rounded-rect path that clips the bottom-right corner */
function floppyBodyPath() {
  const x = BODY_X, y = BODY_Y, w = BODY_W, h = BODY_H, r = CORNER_R;
  // Top-left corner notch (write-protect slot)
  const notch = 24;
  return [
    `M ${x + notch} ${y}`,
    `L ${x + w - r} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + r}`,
    `L ${x + w} ${y + h - r}`,
    `Q ${x + w} ${y + h} ${x + w - r} ${y + h}`,
    `L ${x + r} ${y + h}`,
    `Q ${x} ${y + h} ${x} ${y + h - r}`,
    `L ${x} ${y + notch}`,
    `Z`,
  ].join(' ');
}

// ── Sector tick ring ──────────────────────────────────────────────────────

function buildSectorRing(usedSectors) {
  const g = el('g', { 'aria-hidden': 'true', class: 'floppy__ring' });
  const total = TOTAL_SECTORS; // 2880
  const TWO_PI = Math.PI * 2;
  const startAngle = -Math.PI / 2; // top

  for (let i = 0; i < total; i++) {
    const angle = startAngle + (i / total) * TWO_PI;
    const outer = RING_R + 7;
    const inner = RING_R + 1;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const x1 = HUB_CX + inner * cos, y1 = HUB_CY + inner * sin;
    const x2 = HUB_CX + outer * cos, y2 = HUB_CY + outer * sin;
    const lit = i < usedSectors;
    const tick = el('line', {
      x1, y1, x2, y2,
      stroke: lit ? '#e06030' : '#445577',
      'stroke-width': '1',
      class: lit ? 'tick tick--lit' : 'tick',
    });
    g.appendChild(tick);
  }
  return g;
}

// ── Budget breakdown popover ──────────────────────────────────────────────

function fmtBytes(n) {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function buildBudgetPopover(bd) {
  const rows = [
    ['Boot sector', BOOT_BYTES, '1 × 512 B'],
    ['FAT × 2', FAT_BYTES, '18 sectors'],
    ['Root directory', ROOT_DIR_BYTES, '14 sectors, 224 entries'],
    ['Viewer HTML', bd.viewerBytes, 'self-opening viewer'],
    ['HTML wrapper + base64', Math.ceil((bd.containerHeaderBytes + bd.archiveHeaderBytes + bd.ciphertextTagBytes) * 4 / 3), 'LDSK header overhead'],
    ['Container header', bd.containerHeaderBytes, 'LDSK header 38 B + length 4 B'],
    ['README.TXT', bd.readmeBytes, 'plain text'],
    ['User content budget', bd.userBudgetBytes, `${fmtBytes(bd.usedBytes)} used`],
  ];

  const div = document.createElement('div');
  div.className = 'floppy-budget';
  div.setAttribute('role', 'dialog');
  div.setAttribute('aria-label', 'Budget breakdown');
  div.setAttribute('aria-modal', 'true');
  div.innerHTML = `
    <div class="floppy-budget__header">
      <strong>Disk space breakdown</strong>
      <button class="floppy-budget__close" aria-label="Close breakdown">✕</button>
    </div>
    <table class="floppy-budget__table">
      <caption class="sr-only">Disk space allocation in bytes</caption>
      <thead><tr><th>Component</th><th>Bytes</th><th>Notes</th></tr></thead>
      <tbody>
        ${rows.map(([label, bytes, note]) => `
          <tr>
            <td>${label}</td>
            <td style="font-variant-numeric:tabular-nums;text-align:right">${fmtBytes(bytes)}</td>
            <td style="color:var(--color-text-secondary);font-size:.85em">${note}</td>
          </tr>`).join('')}
      </tbody>
      <tfoot>
        <tr>
          <th>Total disk</th>
          <td style="font-variant-numeric:tabular-nums;text-align:right">${fmtBytes(DISK_SIZE)}</td>
          <td style="color:var(--color-text-secondary);font-size:.85em">1,474,560 bytes</td>
        </tr>
      </tfoot>
    </table>`;
  return div;
}

// ── Main mount function ───────────────────────────────────────────────────

export async function mountFloppy(container) {
  // Generation guard: if another mountFloppy(container) starts before this
  // one's async work finishes, the later call wins and this one silently exits.
  container._floppyGen = (container._floppyGen || 0) + 1;
  const myGen = container._floppyGen;

  container.innerHTML = '';

  // Inject component CSS
  if (!document.getElementById('floppy-css')) {
    const s = document.createElement('style');
    s.id = 'floppy-css';
    s.textContent = `
.floppy-wrap { display:flex;flex-wrap:wrap;gap:var(--space-lg);align-items:flex-start;justify-content:center; }
.floppy-svg-wrap { position:relative;display:inline-block; }
.floppy-svg { width:min(320px,90vw);height:auto;display:block; }
@media (min-width:900px) {
  .floppy-wrap { flex-wrap:nowrap; gap:2rem; }
  .floppy-svg-wrap { flex-shrink:0; }
  .floppy-svg { width:448px; }
  .floppy-controls { flex:1; min-width:240px; max-width:none; }
}
.floppy-label-edit { background:transparent;border:none;width:100%;font:inherit;cursor:text; }
.floppy-label-edit:focus { outline:2px dashed #8899bb;border-radius:3px; }
.floppy-controls { flex:1;min-width:260px;max-width:420px;display:flex;flex-direction:column;gap:var(--space-md); }
.floppy-budget {
  position:absolute;top:10px;left:10px;right:10px;
  background:var(--color-bg);border:1px solid var(--color-border);
  border-radius:var(--border-radius-lg);padding:var(--space-md);
  box-shadow:var(--shadow-lg);z-index:10;
}
.floppy-budget__header { display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem; }
.floppy-budget__close { background:none;border:none;cursor:pointer;font-size:1.1rem;padding:.2rem .4rem; }
.floppy-budget__table { width:100%;border-collapse:collapse;font-size:.85rem; }
.floppy-budget__table th, .floppy-budget__table td { padding:.25rem .4rem;border-bottom:1px solid var(--color-border); }
.floppy-budget__table th { text-align:left; }
.capacity-bar { background:var(--color-border);border-radius:4px;height:12px;overflow:hidden; }
.capacity-bar__fill { height:100%;background:linear-gradient(90deg,#4a7,#e06030);transition:width .3s; }
.capacity-info { font-size:.9rem;display:flex;justify-content:space-between; }
.floppy-actions { display:flex;flex-wrap:wrap;gap:.5rem; }
.floppy-actions button { flex:1;min-width:100px; }
.floppy-status { font-size:.85rem;color:var(--color-text-secondary);text-align:center; }
.floppy-label-title { font-size:.7rem;fill:#6677aa;dominant-baseline:hanging; }
.protected-badge {
  display:inline-block;padding:.15rem .4rem;border-radius:.2rem;
  background:#b02020;color:#fff;font-size:.8rem;font-weight:600;letter-spacing:.05em;
}
    `;
    document.head.appendChild(s);
  }

  const state = await getState();
  const meta = state.meta;
  const items = state.items;
  const sealed = meta.sealed;
  const unlocked = state.unlocked;

  // Calculate budget
  const viewerBytes = new TextEncoder().encode(VIEWER_TEMPLATE).byteLength;
  const usedBytes = items.reduce((s, it) => s + (it.data ? it.data.length : 0), 0);
  const bd = budgetBreakdown(viewerBytes, usedBytes);
  const usedSectors = Math.min(TOTAL_SECTORS, Math.round((usedBytes / bd.userBudgetBytes) * DATA_AREA_SECTORS));

  // ── SVG ──────────────────────────────────────────────────────────────

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'floppy-svg',
    role: 'img',
    'aria-label': 'Floppy disk — ' + (meta.label || 'unlabelled') + (sealed ? ', write-protected' : ', unsealed'),
  });

  // Defs: clip, shadow
  const defs = el('defs');

  // Drop shadow filter
  const filt = el('filter', { id: 'floppy-shadow', x: '-10%', y: '-10%', width: '130%', height: '130%' });
  const fe1 = el('feDropShadow', { dx: '3', dy: '4', stdDeviation: '5', 'flood-opacity': '0.35' });
  filt.appendChild(fe1);
  defs.appendChild(filt);
  svg.appendChild(defs);

  // Body
  const body = el('path', {
    d: floppyBodyPath(),
    fill: '#2b3a55',
    filter: 'url(#floppy-shadow)',
    class: 'floppy__body',
  });
  svg.appendChild(body);

  // Metal shutter on the top edge
  const shutterG = el('g', { class: 'floppy__shutter', 'aria-hidden': 'true' });
  shutterG.appendChild(el('rect', {
    x: SHUTTER_X, y: SHUTTER_Y, width: SHUTTER_W, height: SHUTTER_H,
    fill: '#c9ccd1', stroke: '#9aa0a8', 'stroke-width': 1, rx: 2,
  }));
  // Shutter window: open (media visible) while unsealed, closed when sealed
  shutterG.appendChild(el('rect', {
    x: WINDOW_X, y: WINDOW_Y, width: WINDOW_W, height: WINDOW_H,
    fill: sealed ? '#b4b9c0' : '#3b2f2a', stroke: '#9aa0a8', 'stroke-width': 1, rx: 3,
  }));
  // Pressed groove beside the window
  shutterG.appendChild(el('rect', {
    x: SHUTTER_X + 16, y: SHUTTER_Y + 22, width: 46, height: 6, fill: '#b4b9c0', rx: 2,
  }));
  svg.appendChild(shutterG);

  // Label area
  const labelRect = el('rect', {
    x: LABEL_X, y: LABEL_Y, width: LABEL_W, height: LABEL_H,
    fill: '#f3ead2', rx: 6, stroke: '#c8b88a', 'stroke-width': 1,
  });
  svg.appendChild(labelRect);

  // "LAST DISK" title on label
  svg.appendChild(el('text', {
    x: LABEL_X + LABEL_W / 2, y: LABEL_Y + 18,
    'text-anchor': 'middle', 'font-family': 'Georgia, serif',
    'font-size': '14', 'font-weight': 'bold', fill: '#1a2a44',
  }, 'LAST DISK'));

  // Dividing line under title
  svg.appendChild(el('line', {
    x1: LABEL_X + 10, y1: LABEL_Y + 24,
    x2: LABEL_X + LABEL_W - 10, y2: LABEL_Y + 24,
    stroke: '#c8b88a', 'stroke-width': 1,
  }));

  // Editable family name line (foreignObject)
  const foName = el('foreignObject', {
    x: LABEL_X + 6, y: LABEL_Y + 28, width: LABEL_W - 12, height: 36,
  });
  const divName = document.createElement('div');
  divName.style.cssText = 'font-size:12px;font-family:Georgia,serif;color:#1a2a44;padding:2px 4px;';
  if (!sealed && unlocked) {
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.value = meta.label || '';
    inp.placeholder = 'Family name…';
    inp.maxLength = 40;
    inp.setAttribute('aria-label', 'Disk label (family name)');
    inp.style.cssText = 'width:100%;border:none;border-bottom:1px dashed #aaa;background:transparent;font:inherit;color:inherit;outline:none;';
    inp.addEventListener('change', async () => {
      await updateMeta({ label: inp.value.trim() });
    });
    divName.appendChild(inp);
  } else {
    divName.textContent = meta.label || '(no label)';
  }
  foName.appendChild(divName);
  svg.appendChild(foName);

  // Sealed date
  if (meta.sealedDate) {
    svg.appendChild(el('text', {
      x: LABEL_X + 8, y: LABEL_Y + 76,
      'font-family': 'monospace', 'font-size': '9', fill: '#5a6a7a',
    }, `Sealed: ${meta.sealedDate}`));
  }
  // Drill date
  if (meta.drillDate) {
    svg.appendChild(el('text', {
      x: LABEL_X + 8, y: LABEL_Y + 90,
      'font-family': 'monospace', 'font-size': '9', fill: '#4a7a5a',
    }, `Last drill: ${meta.drillDate}`));
  }

  // "PROTECTED" badge on label when sealed
  if (sealed) {
    const badge = el('rect', {
      x: LABEL_X + LABEL_W - 76, y: LABEL_Y + 66,
      width: 68, height: 18, fill: '#b02020', rx: 3,
    });
    svg.appendChild(badge);
    svg.appendChild(el('text', {
      x: LABEL_X + LABEL_W - 42, y: LABEL_Y + 79,
      'text-anchor': 'middle', 'font-family': 'monospace',
      'font-size': '9', 'font-weight': 'bold', fill: '#fff',
      'letter-spacing': '1',
    }, 'PROTECTED'));
  }

  // Sector tick ring (before hub)
  svg.appendChild(buildSectorRing(usedSectors));

  // Hub circle
  svg.appendChild(el('circle', {
    cx: HUB_CX, cy: HUB_CY, r: HUB_R,
    fill: '#8899aa', stroke: '#667788', 'stroke-width': 2,
  }));
  // Hub inner detail
  svg.appendChild(el('circle', {
    cx: HUB_CX, cy: HUB_CY, r: HUB_R - 8,
    fill: '#445566',
  }));
  // Centre spindle hole
  svg.appendChild(el('circle', {
    cx: HUB_CX, cy: HUB_CY, r: 5,
    fill: '#1a2530',
  }));

  // Write-protect slider (bottom-left): a track with a slider; sealed = slider
  // moved down and the hole open, like a real write-protected disk.
  const tabX = TAB_OPEN_X;
  const tabY = sealed ? TAB_SEALED_Y : TAB_OPEN_Y;
  const tabGroup = el('g', { class: 'floppy__tab', 'aria-hidden': 'true' });
  tabGroup.appendChild(el('rect', {
    x: tabX - 2, y: TAB_OPEN_Y - 2, width: TAB_SIZE + 4, height: TAB_SEALED_Y - TAB_OPEN_Y + TAB_SIZE + 4,
    fill: '#151d2b', rx: 3,
  }));
  tabGroup.appendChild(el('rect', {
    x: tabX, y: tabY, width: TAB_SIZE, height: TAB_SIZE,
    fill: sealed ? '#d0a030' : '#3a7a3a', rx: 2,
    stroke: '#667788', 'stroke-width': 1,
  }));
  svg.appendChild(tabGroup);
  // Density hole (bottom-right)
  svg.appendChild(el('rect', {
    x: HD_X, y: HD_Y, width: HD_SIZE, height: HD_SIZE, fill: '#151d2b', rx: 2, 'aria-hidden': 'true',
  }));

  // Capacity ring info button (small circle on ring)
  const infoBtn = el('circle', {
    cx: HUB_CX + RING_R + 12, cy: HUB_CY,
    r: 10, fill: '#3a4a66', stroke: '#6677aa', 'stroke-width': 1,
    class: 'floppy__info-btn', cursor: 'pointer',
    tabindex: '0', role: 'button',
    'aria-label': 'Show budget breakdown',
  });
  svg.appendChild(infoBtn);
  svg.appendChild(el('text', {
    x: HUB_CX + RING_R + 12, y: HUB_CY + 1,
    'text-anchor': 'middle', 'dominant-baseline': 'middle',
    'font-family': 'monospace', 'font-size': '10', fill: '#c9d4ee',
    'pointer-events': 'none',
  }, 'i'));

  // ── Wrapper ──────────────────────────────────────────────────────────

  const wrap = document.createElement('div');
  wrap.className = 'floppy-wrap';

  const svgWrap = document.createElement('div');
  svgWrap.className = 'floppy-svg-wrap';
  svgWrap.appendChild(svg);

  const ctrl = document.createElement('div');
  ctrl.className = 'floppy-controls';

  // State label
  const statusP = document.createElement('p');
  statusP.className = 'floppy-status';
  if (!unlocked) {
    statusP.innerHTML = `<strong>Disk locked.</strong> Enter your passphrase to unseal.`;
  } else if (sealed) {
    statusP.innerHTML = `<strong>Write-protected.</strong> Unseal to add items.`;
  } else {
    statusP.innerHTML = `<strong>Unsealed.</strong> Ready to add items.`;
  }
  ctrl.appendChild(statusP);

  // Capacity bar
  const pct = Math.min(100, bd.userBudgetBytes > 0 ? (usedBytes / bd.userBudgetBytes) * 100 : 0);
  const remaining = Math.max(0, bd.userBudgetBytes - usedBytes);

  const capLabel = document.createElement('div');
  capLabel.className = 'capacity-info';
  capLabel.innerHTML = `<span>Used: ${fmtBytes(usedBytes)}</span><span>Free: ${fmtBytes(remaining)}</span>`;
  ctrl.appendChild(capLabel);

  const bar = document.createElement('div');
  bar.className = 'capacity-bar';
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuenow', Math.round(pct));
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-label', `Disk usage: ${Math.round(pct)}%`);
  const fill = document.createElement('div');
  fill.className = 'capacity-bar__fill';
  fill.style.width = `${pct}%`;
  bar.appendChild(fill);
  ctrl.appendChild(bar);

  const sectorsUsedP = document.createElement('p');
  sectorsUsedP.style.cssText = 'font-size:.8rem;color:var(--color-text-secondary);margin:.25rem 0;text-align:center;';
  sectorsUsedP.textContent = `${usedSectors} of ${TOTAL_SECTORS} sectors used`;
  ctrl.appendChild(sectorsUsedP);

  // Actions
  const actions = document.createElement('div');
  actions.className = 'floppy-actions';

  if (!unlocked) {
    const btnUnlock = document.createElement('button');
    btnUnlock.className = 'primary';
    btnUnlock.textContent = 'Insert disk…';
    btnUnlock.addEventListener('click', () => navigate('seal'));
    actions.appendChild(btnUnlock);
  } else if (sealed) {
    const btnUnseal = document.createElement('button');
    btnUnseal.className = 'primary';
    btnUnseal.textContent = 'Unseal disk…';
    btnUnseal.addEventListener('click', () => navigate('seal'));
    actions.appendChild(btnUnseal);
  } else {
    const btnItems = document.createElement('button');
    btnItems.className = 'primary';
    btnItems.textContent = 'Add items';
    btnItems.addEventListener('click', () => navigate('checklist'));
    actions.appendChild(btnItems);

    const btnSeal = document.createElement('button');
    btnSeal.textContent = 'Seal & export…';
    btnSeal.addEventListener('click', () => navigate('seal'));
    actions.appendChild(btnSeal);
  }

  const btnDrill = document.createElement('button');
  btnDrill.textContent = 'Drill (verify)';
  btnDrill.addEventListener('click', () => navigate('drill'));
  actions.appendChild(btnDrill);

  ctrl.appendChild(actions);
  wrap.appendChild(svgWrap);
  wrap.appendChild(ctrl);

  // Guard: if a newer mountFloppy(container) has already started (and cleared
  // the container), don't append stale DOM.
  if (container._floppyGen !== myGen) return;
  container.appendChild(wrap);

  // ── Budget popover toggle ─────────────────────────────────────────────

  let popover = null;
  function showPopover() {
    if (popover) { popover.remove(); popover = null; return; }
    popover = buildBudgetPopover(bd);
    svgWrap.appendChild(popover);
    popover.querySelector('.floppy-budget__close').addEventListener('click', () => {
      popover.remove(); popover = null;
    });
    // Close on Escape
    popover.addEventListener('keydown', e => {
      if (e.key === 'Escape') { popover.remove(); popover = null; }
    });
    popover.querySelector('.floppy-budget__close').focus();
  }

  infoBtn.addEventListener('click', showPopover);
  infoBtn.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showPopover(); }
  });

  // Live-refresh on store changes — register at most once per container.
  // We store the unsubscribe handle on the container so a re-render can
  // tear it down before creating a new one.
  if (container._floppyUnsub) {
    container._floppyUnsub();
  }
  // myGen was captured at the top of this mount; the subscribe callback
  // skips if a newer mountFloppy has already bumped _floppyGen.
  container._floppyUnsub = subscribe(() => {
    if (container._floppyGen !== myGen) return;
    mountFloppy(container);
  });
}
