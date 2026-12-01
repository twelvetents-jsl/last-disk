/**
 * src/ui/checklist-ui.js — Checklist screen (task 13)
 *
 * Shows the 15 essentials from Ready.gov (+ 2 "our addition" groups),
 * progress "n of 15 essentials", Ready.gov citation with links,
 * per-category items panel, and sound toggle. Re-renders on store changes,
 * so an import ticks its essential at once; open groups stay open.
 */

import { CHECKLIST_DATA } from '../lib/checklist.js';
import { getState, subscribe } from '../store.js';
import { mountItems } from './items.js';
import { isSoundEnabled, setSoundEnabled } from './sound.js';
import { navigate } from '../main.js';

const READYGOV_URL = 'https://www.ready.gov/financial-preparedness';
const READYGOV_KIT_URL = 'https://www.ready.gov/kit';

// Kept across re-renders: which groups are open, and the item panels whose
// store subscriptions must be dropped when the screen is rebuilt.
const openGroups = new Set();
let itemPanels = [];

function countEssentials(items) {
  // Count how many individual essentials (checklist sub-items) are covered.
  // An essential is covered when at least one store item has matching category
  // and essential fields.  Items without an essential field are ignored for
  // progress counting (they still appear in the category panel).
  let n = 0;
  for (const cat of CHECKLIST_DATA) {
    if (cat.isCustom) continue;
    for (const ess of cat.items) {
      const covered = items.some(i => i.category === cat.id && i.essential === ess.id);
      if (covered) n++;
    }
  }
  return n;
}

function totalEssentials() {
  return CHECKLIST_DATA.filter(c => !c.isCustom).reduce((s, c) => s + c.items.length, 0);
}

export async function mountChecklist(container) {
  // Generation guard: later calls win.
  container._checklistGen = (container._checklistGen || 0) + 1;
  const myGen = container._checklistGen;

  // Item panels from the previous render subscribed to the store; drop them.
  for (const sub of itemPanels) {
    if (sub._itemsUnsub) { sub._itemsUnsub(); sub._itemsUnsub = null; }
  }
  itemPanels = [];

  container.innerHTML = '';

  if (!document.getElementById('checklist-css')) {
    const s = document.createElement('style');
    s.id = 'checklist-css';
    s.textContent = `
.checklist-wrap { display:flex;flex-direction:column;gap:var(--space-md); }
.checklist-header { display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem; }
.checklist-progress { font-size:1rem;font-weight:600; }
.checklist-progress-bar { background:var(--color-border);border-radius:4px;height:10px;overflow:hidden;width:200px; }
.checklist-progress-fill { height:100%;background:#4a9;transition:width .3s; }
.checklist-citation { font-size:.82rem;color:var(--color-text-secondary);margin-top:.1rem; }
.checklist-citation a { color:var(--color-accent); }
.checklist-sound { display:flex;align-items:center;gap:.5rem;font-size:.88rem; }
.checklist-groups { display:flex;flex-direction:column;gap:var(--space-md); }
.checklist-group {
  border:1px solid var(--color-border);border-radius:.5rem;overflow:hidden;
}
.checklist-group__header {
  display:flex;align-items:center;justify-content:space-between;
  padding:.6rem var(--space-md);background:var(--color-surface);cursor:pointer;
  user-select:none;
}
.checklist-group__header:focus { outline:2px solid var(--color-accent); }
.checklist-group__title { font-weight:600;margin:0; }
.checklist-group__badge {
  display:inline-flex;align-items:center;justify-content:center;
  min-width:1.4rem;height:1.4rem;border-radius:.7rem;
  background:var(--color-accent);color:#fff;font-size:.75rem;font-weight:700;
  padding:0 .3rem;
}
.checklist-group__badge--empty { background:var(--color-border);color:var(--color-text-secondary); }
.checklist-group__custom-badge {
  font-size:.75rem;padding:.1rem .4rem;border-radius:.2rem;
  background:#e8f4ff;border:1px solid #aad;color:#336;
}
.checklist-group__body { padding:var(--space-md); }
.checklist-items-list { list-style:none;margin:0 0 .75rem;padding:0; }
.checklist-items-list li { display:flex;align-items:center;gap:.5rem;padding:.2rem 0; }
.checklist-items-list .check { font-size:1rem; }
.checklist-items-list .item-desc { font-size:.88rem;color:var(--color-text-secondary); }
.checklist-group--collapsed .checklist-group__body { display:none; }
.item-names { font-size:.8rem;color:var(--color-text-secondary);margin-top:.15rem;font-style:italic; }
    `;
    document.head.appendChild(s);
  }

  const state = await getState();
  const items = state.items;
  const sealed = state.meta.sealed;

  const nEssentials = countEssentials(items);
  const totalE = totalEssentials();

  const wrap = document.createElement('div');
  wrap.className = 'checklist-wrap';

  // ── Header ────────────────────────────────────────────────────────────

  const header = document.createElement('div');
  header.className = 'checklist-header';

  const progressDiv = document.createElement('div');
  const pct = totalE > 0 ? Math.round((nEssentials / totalE) * 100) : 0;
  progressDiv.innerHTML = `
    <div class="checklist-progress" aria-live="polite">
      ${nEssentials} of ${totalE} essentials
    </div>
    <div class="checklist-progress-bar" role="progressbar"
         aria-valuenow="${nEssentials}" aria-valuemin="0" aria-valuemax="${totalE}"
         aria-label="Checklist progress">
      <div class="checklist-progress-fill" style="width:${pct}%"></div>
    </div>
    <div class="checklist-citation">
      Based on <a href="${READYGOV_URL}" target="_blank" rel="noopener noreferrer">
        Ready.gov Financial Preparedness</a> and
      <a href="${READYGOV_KIT_URL}" target="_blank" rel="noopener noreferrer">Build a Kit</a>
    </div>
  `;
  header.appendChild(progressDiv);

  // Sound toggle
  const soundDiv = document.createElement('div');
  soundDiv.className = 'checklist-sound';
  const soundCheck = document.createElement('input');
  soundCheck.type = 'checkbox';
  soundCheck.id = 'sound-toggle';
  soundCheck.checked = isSoundEnabled();
  soundCheck.setAttribute('aria-label', 'Enable drive sounds');
  const soundLabel = document.createElement('label');
  soundLabel.htmlFor = 'sound-toggle';
  soundLabel.textContent = 'Drive sounds';
  soundCheck.addEventListener('change', () => setSoundEnabled(soundCheck.checked));
  soundDiv.appendChild(soundCheck);
  soundDiv.appendChild(soundLabel);
  header.appendChild(soundDiv);

  wrap.appendChild(header);

  // ── Groups ────────────────────────────────────────────────────────────

  const groups = document.createElement('div');
  groups.className = 'checklist-groups';

  for (const cat of CHECKLIST_DATA) {
    const catItems = items.filter(i => i.category === cat.id);
    // How many essentials in this category have at least one item covering them
    const coveredEssentials = cat.items.filter(ess =>
      catItems.some(i => i.essential === ess.id)
    ).length;

    const group = document.createElement('div');
    group.className = 'checklist-group';

    const hdr = document.createElement('div');
    hdr.className = 'checklist-group__header';
    hdr.setAttribute('tabindex', '0');
    hdr.setAttribute('role', 'button');
    hdr.setAttribute('aria-expanded', 'false');
    hdr.setAttribute('aria-controls', `grp-${cat.id}`);

    hdr.innerHTML = `
      <span class="checklist-group__title">${esc(cat.title)}</span>
      <span style="display:flex;gap:.4rem;align-items:center;">
        ${cat.isCustom ? `<span class="checklist-group__custom-badge">Our suggestion</span>` : ''}
        <span class="checklist-group__badge ${coveredEssentials === 0 ? 'checklist-group__badge--empty' : ''}"
              aria-label="${coveredEssentials} of ${cat.items.length} essentials covered">
          ${coveredEssentials}/${cat.items.length}
        </span>
      </span>
    `;

    const body = document.createElement('div');
    body.className = 'checklist-group__body';
    body.id = `grp-${cat.id}`;

    // Checklist sub-items
    const ul = document.createElement('ul');
    ul.className = 'checklist-items-list';
    for (const checkItem of cat.items) {
      // Items that tick this specific essential
      const coveringItems = catItems.filter(i => i.essential === checkItem.id);
      const hasIt = coveringItems.length > 0;
      const li = document.createElement('li');
      li.innerHTML = `
        <span class="check" aria-hidden="true">${hasIt ? '✅' : '☐'}</span>
        <div>
          <div>${esc(checkItem.title)}</div>
          <div class="item-desc">${esc(checkItem.description)}</div>
          ${hasIt ? `<div class="item-names">${coveringItems.map(i => esc(i.name)).join(', ')}</div>` : ''}
        </div>
      `;
      ul.appendChild(li);
    }
    body.appendChild(ul);

    // Items sub-mount (expandable)
    const subContainer = document.createElement('div');
    body.appendChild(subContainer);
    itemPanels.push(subContainer);

    let expanded = false;
    function toggleGroup() {
      expanded = !expanded;
      group.classList.toggle('checklist-group--collapsed', !expanded);
      hdr.setAttribute('aria-expanded', String(expanded));
      if (expanded) {
        openGroups.add(cat.id);
        mountItems(subContainer, cat.id);
      } else {
        openGroups.delete(cat.id);
        if (subContainer._itemsUnsub) { subContainer._itemsUnsub(); subContainer._itemsUnsub = null; }
        subContainer.innerHTML = '';
      }
    }
    // Start collapsed, unless the group was open before this re-render
    group.classList.add('checklist-group--collapsed');
    if (openGroups.has(cat.id)) toggleGroup();

    hdr.addEventListener('click', toggleGroup);
    hdr.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleGroup(); }
    });

    group.appendChild(hdr);
    group.appendChild(body);
    groups.appendChild(group);
  }

  wrap.appendChild(groups);

  // ── Manage all items link ─────────────────────────────────────────────

  const allBtn = document.createElement('button');
  allBtn.textContent = '📂 Manage all items';
  allBtn.addEventListener('click', () => navigate('checklist-items'));
  wrap.appendChild(allBtn);

  if (container._checklistGen !== myGen) return;
  container.appendChild(wrap);

  // Live update: progress, ticks and badges follow the store. The router
  // (main.js attach) swaps this listener for a re-render of the visible route.
  if (container._checklistUnsub) container._checklistUnsub();
  container._checklistUnsub = subscribe(() => mountChecklist(container));
}

function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
