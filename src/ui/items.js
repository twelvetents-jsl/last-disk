/**
 * src/ui/items.js — Add, fit, rename, re-categorise, reorder, remove items
 *
 * Mounted by checklist-ui.js and directly by navigation.
 * Uses: store.js, fit.js, geometry.js, checklist.js
 *
 * Supported types:
 *   image/* — fits with OffscreenCanvas/canvas.toBlob in photocopy or photo mode
 *   application/pdf — stored as-is (up to budget share)
 *   text — textarea note ≤ 4,000 chars
 */

import { CHECKLIST_DATA } from '../lib/checklist.js';
import { firstUnticked } from '../lib/checklist.js';
import { findFit } from '../lib/fit.js';
import { budgetBreakdown, TOTAL_SECTORS, DATA_AREA_SECTORS } from '../lib/geometry.js';
import { VIEWER_TEMPLATE } from '../generated/viewer-template.js';
import {
  getState, addItem, removeItem, updateItem, reorderItems, subscribe,
} from '../store.js';
import { playSeek, playClick } from './sound.js';

// ── Helpers ───────────────────────────────────────────────────────────────

function uid() { return Math.random().toString(36).slice(2, 10); }

function fmtBytes(n) {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function categoryOptions(selected) {
  return CHECKLIST_DATA.map(cat =>
    `<option value="${esc(cat.id)}" ${cat.id === selected ? 'selected' : ''}>${esc(cat.title)}</option>`
  ).join('');
}

function essentialOptions(categoryId, selected) {
  const cat = CHECKLIST_DATA.find(c => c.id === categoryId);
  if (!cat) return '<option value="">—</option>';
  return ['<option value="">— none —</option>', ...cat.items.map(ess =>
    `<option value="${esc(ess.id)}" ${ess.id === selected ? 'selected' : ''}>${esc(ess.title)}</option>`
  )].join('');
}

// ── Image fitting with OffscreenCanvas ───────────────────────────────────

/**
 * Compress a File/Blob image to fit within targetBytes.
 * Returns { data: Uint8Array, mimeType, beforeBytes, afterBytes, scale, quality } or throws.
 */
async function fitImage(file, targetBytes, mode = 'photocopy') {
  const beforeBytes = file.size;

  const imgBitmap = await createImageBitmap(file);
  const origW = imgBitmap.width, origH = imgBitmap.height;
  const longEdge = Math.max(origW, origH);

  // Scale pixel dimensions to fit long-edge
  function dims(longEdgePx) {
    if (origW >= origH) return [longEdgePx, Math.round(longEdgePx * origH / origW)];
    return [Math.round(longEdgePx * origW / origH), longEdgePx];
  }

  const mimeType = 'image/jpeg';
  const minLongEdge = mode === 'photocopy' ? 1600 : 1024;
  const startLongEdge = Math.min(longEdge, 3200);

  async function sizeOf(scale, quality) {
    const [w, h] = dims(scale);
    const canvas = new OffscreenCanvas(w, h);
    const ctx2d = canvas.getContext('2d');
    if (mode === 'photocopy') {
      // Greyscale via filter
      ctx2d.filter = 'grayscale(100%)';
    }
    ctx2d.drawImage(imgBitmap, 0, 0, w, h);
    const blob = await canvas.convertToBlob({ type: mimeType, quality });
    return blob.size;
  }

  const result = await findFit({
    currentScale: startLongEdge,
    currentQuality: 0.92,
    targetBytes,
    getSize: sizeOf,
    mode,
  });

  imgBitmap.close();

  if (!result) {
    // Refused — give exact overflow at floor
    const floorBytes = await sizeOf(minLongEdge, 0.5);
    throw Object.assign(new Error('overflow'), { overflow: true, minBytes: floorBytes });
  }

  // Render final image
  const [w, h] = dims(result.scale);
  const canvas = new OffscreenCanvas(w, h);
  const ctx2d = canvas.getContext('2d');
  if (mode === 'photocopy') ctx2d.filter = 'grayscale(100%)';
  ctx2d.drawImage(await createImageBitmap(file), 0, 0, w, h);
  const finalBlob = await canvas.convertToBlob({ type: mimeType, quality: result.quality });
  const data = new Uint8Array(await finalBlob.arrayBuffer());

  return {
    data,
    mimeType,
    beforeBytes,
    afterBytes: data.byteLength,
    scale: result.scale,
    quality: result.quality,
  };
}

// ── Budget share ──────────────────────────────────────────────────────────

function computeBudget(currentItems, addingCount = 1) {
  const viewerBytes = new TextEncoder().encode(VIEWER_TEMPLATE).byteLength;
  const usedBytes = currentItems.reduce((s, it) => s + (it.data ? it.data.length : 0), 0);
  const bd = budgetBreakdown(viewerBytes, usedBytes);
  const remaining = Math.max(0, bd.userBudgetBytes - usedBytes);
  // Reserve 32 KB for notes and manifest
  const RESERVE = 32 * 1024;
  const share = Math.max(0, (remaining - RESERVE) / addingCount);
  return { share, remaining, bd };
}

// ── Item card DOM ─────────────────────────────────────────────────────────

function buildItemCard(item, sealed, onRemove, onRename, onRecat, onReessential) {
  const card = document.createElement('div');
  card.className = 'item-card';
  card.dataset.id = item.id;
  card.setAttribute('draggable', sealed ? 'false' : 'true');

  const dataBytes = item.data ? item.data.length : 0;
  const preview = (() => {
    if (!item.data || !item.mimeType) return '';
    if (item.mimeType.startsWith('image/')) {
      const blob = new Blob([item.data], { type: item.mimeType });
      const url = URL.createObjectURL(blob);
      return `<img src="${url}" alt="${esc(item.name)}" class="item-card__thumb" loading="lazy">`;
    }
    if (item.mimeType === 'application/pdf') {
      return `<span class="item-card__icon" aria-hidden="true">📄</span>`;
    }
    return `<span class="item-card__icon" aria-hidden="true">📝</span>`;
  })();

  card.innerHTML = `
    <div class="item-card__drag" aria-hidden="true" title="Drag to reorder">⠿</div>
    <div class="item-card__preview">${preview}</div>
    <div class="item-card__meta">
      ${sealed
        ? `<strong class="item-card__name">${esc(item.name)}</strong>`
        : `<input class="item-card__name-input" type="text" value="${esc(item.name)}"
              aria-label="Item name" maxlength="80">`
      }
      <div class="item-card__details">
        <span class="item-card__size">${fmtBytes(dataBytes)}</span>
        ${sealed ? '' : `
          <select class="item-card__cat" aria-label="Category">
            ${categoryOptions(item.category)}
          </select>
          <select class="item-card__essential" aria-label="Covers essential">
            ${essentialOptions(item.category, item.essential)}
          </select>`
        }
      </div>
    </div>
    ${sealed ? '' : `<button class="item-card__remove" aria-label="Remove ${esc(item.name)}">✕</button>`}
  `;

  if (!sealed) {
    const nameIn = card.querySelector('.item-card__name-input');
    nameIn?.addEventListener('change', () => onRename(item.id, nameIn.value.trim() || item.name));

    const catSel = card.querySelector('.item-card__cat');
    catSel?.addEventListener('change', () => {
      // When category changes, reset essential to first unticked of new category
      onRecat(item.id, catSel.value);
    });

    const essSel = card.querySelector('.item-card__essential');
    essSel?.addEventListener('change', () => onReessential(item.id, essSel.value || undefined));

    card.querySelector('.item-card__remove')?.addEventListener('click', () => onRemove(item.id));
  }

  return card;
}

// ── Drag-to-reorder ───────────────────────────────────────────────────────

function setupDragReorder(list, getIds, onReorder) {
  let dragId = null;
  list.addEventListener('dragstart', e => {
    const card = e.target.closest('.item-card');
    if (!card) return;
    dragId = card.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
  });
  list.addEventListener('dragend', e => {
    document.querySelectorAll('.item-card.dragging').forEach(c => c.classList.remove('dragging'));
    dragId = null;
  });
  list.addEventListener('dragover', e => {
    e.preventDefault();
    const card = e.target.closest('.item-card');
    if (!card || card.dataset.id === dragId) return;
    // Insert before or after
    const rect = card.getBoundingClientRect();
    const mid = rect.top + rect.height / 2;
    if (e.clientY < mid) card.classList.add('drag-over-top');
    else card.classList.add('drag-over-bottom');
  });
  list.addEventListener('dragleave', e => {
    const card = e.target.closest('.item-card');
    if (card) { card.classList.remove('drag-over-top', 'drag-over-bottom'); }
  });
  list.addEventListener('drop', e => {
    e.preventDefault();
    const target = e.target.closest('.item-card');
    if (!target || target.dataset.id === dragId) return;
    target.classList.remove('drag-over-top', 'drag-over-bottom');
    const ids = getIds();
    const fromIdx = ids.indexOf(dragId);
    const toIdx = ids.indexOf(target.dataset.id);
    if (fromIdx === -1 || toIdx === -1) return;
    ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, dragId);
    onReorder(ids);
  });
}

// ── Add panel ─────────────────────────────────────────────────────────────

function buildAddPanel(sealed, onAdd, currentItems) {
  const panel = document.createElement('div');
  panel.className = 'items-add-panel';

  if (sealed) {
    panel.innerHTML = `<p class="items-add-panel__locked">Disk is sealed — unseal to add items.</p>`;
    return panel;
  }

  panel.innerHTML = `
    <fieldset class="items-add-panel__fieldset">
      <legend>Add an item</legend>

      <div class="items-add-panel__mode" role="group" aria-label="Image mode">
        <label>
          <input type="radio" name="img-mode" value="photocopy" checked>
          Photocopy (greyscale, ≥1600 px)
        </label>
        <label>
          <input type="radio" name="img-mode" value="photo">
          Photo (colour, ≥1024 px)
        </label>
      </div>

      <div class="items-add-panel__row">
        <label for="add-cat">Category</label>
        <select id="add-cat">${categoryOptions(CHECKLIST_DATA[0].id)}</select>
      </div>

      <div class="items-add-panel__buttons">
        <label class="btn-file" tabindex="0" role="button" aria-label="Import image or PDF">
          📂 Import file
          <input type="file" accept="image/*,application/pdf" multiple class="sr-only" id="add-file">
        </label>
        <label class="btn-file" tabindex="0" role="button" aria-label="Capture from camera">
          📷 Capture
          <input type="file" accept="image/*" capture="environment" class="sr-only" id="add-capture">
        </label>
        <button id="add-note-btn" type="button">📝 Add note</button>
      </div>

      <div id="add-note-area" class="items-add-panel__note hidden">
        <label for="note-name">Note title</label>
        <input id="note-name" type="text" placeholder="e.g. Physician contact" maxlength="80">
        <label for="note-text">Note text (≤ 4,000 characters)</label>
        <textarea id="note-text" rows="6" maxlength="4000" placeholder="Type here…"></textarea>
        <div class="items-add-panel__note-actions">
          <button id="note-save" type="button" class="primary">Save note</button>
          <button id="note-cancel" type="button">Cancel</button>
          <span id="note-counter" aria-live="polite" style="font-size:.8rem;color:var(--color-text-secondary)">0 / 4000</span>
        </div>
      </div>

      <div id="add-status" aria-live="polite" class="items-add-status"></div>
    </fieldset>
  `;

  const getMode = () => panel.querySelector('input[name="img-mode"]:checked')?.value || 'photocopy';
  const getCat = () => panel.querySelector('#add-cat').value;
  const status = panel.querySelector('#add-status');

  async function handleFiles(files) {
    if (!files.length) return;
    status.textContent = `Processing ${files.length} file(s)…`;
    status.className = 'items-add-status';
    const { share, remaining, bd } = computeBudget(currentItems, files.length);
    playSeek();

    // Track essentials assigned in this batch so we don't double-tick
    const assignedThisBatch = [];

    for (const file of Array.from(files)) {
      try {
        let data, mimeType, beforeBytes, afterBytes;
        const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Document';
        const cat = getCat();

        // Auto-assign first unticked essential of the chosen category.
        // Consider both existing items and those assigned in this batch.
        const allSoFar = [...currentItems, ...assignedThisBatch];
        const essential = firstUnticked(cat, allSoFar) ?? undefined;

        if (file.type.startsWith('image/')) {
          const mode = getMode();
          const result = await fitImage(file, share, mode);
          ({ data, mimeType, beforeBytes, afterBytes } = result);
          status.textContent = `✓ ${file.name}: ${fmtBytes(beforeBytes)} → ${fmtBytes(afterBytes)}`;
        } else if (file.type === 'application/pdf') {
          if (file.size > share) {
            const over = file.size - share;
            status.textContent = `✗ ${file.name}: ${fmtBytes(file.size)} exceeds budget by ${fmtBytes(over)}`;
            status.className = 'items-add-status items-add-status--error';
            continue;
          }
          data = new Uint8Array(await file.arrayBuffer());
          mimeType = 'application/pdf';
          beforeBytes = afterBytes = data.byteLength;
          status.textContent = `✓ ${file.name}: ${fmtBytes(afterBytes)}`;
        } else {
          status.textContent = `✗ ${file.name}: unsupported type (${file.type})`;
          status.className = 'items-add-status items-add-status--error';
          continue;
        }

        const newItem = {
          id: uid(),
          name,
          type: file.type.startsWith('image/') ? 'image' : 'pdf',
          category: cat,
          essential,
          mimeType,
          data,
          beforeBytes,
          afterBytes,
        };
        // Track this item for batch essential allocation
        if (essential) assignedThisBatch.push({ category: cat, essential });

        await onAdd(newItem);
        playClick();
      } catch (err) {
        if (err.overflow) {
          const over = err.minBytes - share;
          status.textContent = `✗ ${file.name}: cannot fit — needs ${fmtBytes(over)} more space. Try removing another item.`;
          status.className = 'items-add-status items-add-status--error';
        } else {
          status.textContent = `✗ ${file.name}: ${err.message}`;
          status.className = 'items-add-status items-add-status--error';
        }
      }
    }
  }

  panel.querySelector('#add-file').addEventListener('change', e => handleFiles(e.target.files));
  panel.querySelector('#add-capture').addEventListener('change', e => handleFiles(e.target.files));

  // Note panel
  const noteArea = panel.querySelector('#add-note-area');
  panel.querySelector('#add-note-btn').addEventListener('click', () => {
    noteArea.classList.toggle('hidden');
  });
  panel.querySelector('#note-cancel').addEventListener('click', () => {
    noteArea.classList.add('hidden');
  });
  const noteText = panel.querySelector('#note-text');
  const counter = panel.querySelector('#note-counter');
  noteText.addEventListener('input', () => {
    counter.textContent = `${noteText.value.length} / 4000`;
  });
  panel.querySelector('#note-save').addEventListener('click', async () => {
    const title = panel.querySelector('#note-name').value.trim() || 'Note';
    const text = noteText.value.trim();
    if (!text) { status.textContent = 'Note is empty.'; return; }
    const data = new TextEncoder().encode(text);
    const { share } = computeBudget(currentItems, 1);
    if (data.byteLength > share) {
      const over = data.byteLength - share;
      status.textContent = `Note is ${fmtBytes(over)} over budget.`;
      status.className = 'items-add-status items-add-status--error';
      return;
    }
    await onAdd({
      id: uid(),
      name: title,
      type: 'text',
      category: getCat(),
      mimeType: 'text/plain',
      data,
      beforeBytes: data.byteLength,
      afterBytes: data.byteLength,
    });
    noteText.value = '';
    counter.textContent = '0 / 4000';
    noteArea.classList.add('hidden');
    status.textContent = `✓ Note "${title}" added.`;
    status.className = 'items-add-status';
    playClick();
  });

  return panel;
}

// ── Mount ─────────────────────────────────────────────────────────────────

export async function mountItems(container, categoryFilter) {
  // Generation guard: later calls win, earlier async work exits before commit.
  container._itemsGen = (container._itemsGen || 0) + 1;
  const myGen = container._itemsGen;

  container.innerHTML = '';

  if (!document.getElementById('items-css')) {
    const s = document.createElement('style');
    s.id = 'items-css';
    s.textContent = `
.items-wrap { display:flex;flex-direction:column;gap:var(--space-md); }
.items-list { display:flex;flex-direction:column;gap:.5rem;min-height:40px; }
.item-card {
  display:flex;align-items:center;gap:.5rem;
  padding:.5rem .75rem;border:1px solid var(--color-border);
  border-radius:.25rem;background:var(--color-surface);
}
.item-card.dragging { opacity:.4; }
.item-card.drag-over-top { border-top:2px solid var(--color-accent); }
.item-card.drag-over-bottom { border-bottom:2px solid var(--color-accent); }
.item-card__drag { cursor:grab;color:var(--color-text-secondary);font-size:1.1rem; }
.item-card__preview { width:36px;height:36px;flex-shrink:0;display:flex;align-items:center;justify-content:center; }
.item-card__thumb { width:36px;height:36px;object-fit:cover;border-radius:3px; }
.item-card__icon { font-size:1.6rem; }
.item-card__meta { flex:1;min-width:0; }
.item-card__name { font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
.item-card__name-input { width:100%;border:none;border-bottom:1px dashed var(--color-border);background:transparent;font:inherit; }
.item-card__details { display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-top:.2rem; }
.item-card__size { font-size:.8rem;color:var(--color-text-secondary); }
.item-card__cat { font-size:.8rem;padding:.1rem .3rem;border-radius:.2rem; }
.item-card__essential { font-size:.8rem;padding:.1rem .3rem;border-radius:.2rem; }
.item-card__remove { background:none;border:none;color:var(--color-error);cursor:pointer;font-size:1rem;padding:.2rem .4rem; }
.items-add-panel { margin-top:.5rem; }
.items-add-panel__fieldset { border:1px solid var(--color-border);border-radius:.5rem;padding:var(--space-md); }
.items-add-panel__mode { display:flex;gap:1rem;margin-bottom:.5rem; }
.items-add-panel__row { display:flex;align-items:center;gap:.5rem;margin-bottom:.5rem; }
.items-add-panel__buttons { display:flex;flex-wrap:wrap;gap:.5rem;margin-bottom:.5rem; }
.btn-file {
  display:inline-flex;align-items:center;gap:.25rem;cursor:pointer;
  padding:.35rem .7rem;border:1px solid var(--color-border);border-radius:.25rem;
  background:var(--color-surface);font-size:.9rem;user-select:none;
}
.btn-file:hover { background:var(--color-accent);color:#fff; }
.items-add-panel__note { margin-top:.5rem;display:flex;flex-direction:column;gap:.35rem; }
.items-add-panel__note textarea { font-family:inherit;width:100%;resize:vertical; }
.items-add-panel__note-actions { display:flex;gap:.5rem;align-items:center; }
.items-add-status { min-height:1.4rem;font-size:.88rem;padding:.2rem 0; }
.items-add-status--error { color:var(--color-error); }
.items-empty { color:var(--color-text-secondary);font-size:.9rem;text-align:center;padding:var(--space-lg); }
    `;
    document.head.appendChild(s);
  }

  const state = await getState();
  const items = state.items;
  const sealed = state.meta.sealed;

  // Filter by category if requested
  const displayed = categoryFilter
    ? items.filter(it => it.category === categoryFilter)
    : items;

  const wrap = document.createElement('div');
  wrap.className = 'items-wrap';

  const h2 = document.createElement('h2');
  h2.textContent = categoryFilter
    ? (CHECKLIST_DATA.find(c => c.id === categoryFilter)?.title || 'Items')
    : 'All items';
  wrap.appendChild(h2);

  // Item list
  const list = document.createElement('div');
  list.className = 'items-list';
  list.setAttribute('role', 'list');
  list.setAttribute('aria-label', 'Items on disk');

  if (displayed.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'items-empty';
    empty.textContent = sealed ? 'No items. Unseal disk to add.' : 'No items yet — add one below.';
    list.appendChild(empty);
  } else {
    for (const item of displayed) {
      const card = buildItemCard(
        item,
        sealed,
        async id => { await removeItem(id); playClick(); mountItems(container, categoryFilter); },
        async (id, name) => { await updateItem(id, { name }); mountItems(container, categoryFilter); },
        async (id, cat) => { await updateItem(id, { category: cat }); mountItems(container, categoryFilter); },
        async (id, essential) => { await updateItem(id, { essential }); mountItems(container, categoryFilter); }
      );
      list.appendChild(card);
    }
  }
  wrap.appendChild(list);

  // Drag reorder (not in category-only view — IDs may be a subset)
  if (!sealed && !categoryFilter) {
    setupDragReorder(
      list,
      () => Array.from(list.querySelectorAll('.item-card')).map(c => c.dataset.id),
      async ids => { await reorderItems(ids); mountItems(container, categoryFilter); }
    );
  }

  // Add panel
  const addPanel = buildAddPanel(sealed, async item => {
    await addItem(item);
    mountItems(container, categoryFilter);
  }, items);
  wrap.appendChild(addPanel);

  // Guard: if a newer mountItems(container) has started, don't commit stale DOM.
  if (container._itemsGen !== myGen) return;
  container.appendChild(wrap);

  // Live reload on store changes — register at most once per container.
  if (container._itemsUnsub) {
    container._itemsUnsub();
  }
  container._itemsUnsub = subscribe(() => mountItems(container, categoryFilter));
}
