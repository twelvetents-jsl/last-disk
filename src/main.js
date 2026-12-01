/**
 * src/main.js — LAST DISK boot and routing
 *
 * Hash routes: #disk  #checklist  #seal  #export  #drill  #open
 * Query param: ?demo=1 loads the sample disk.
 */

import { mountFloppy } from './ui/floppy.js';
import { mountItems } from './ui/items.js';
import { mountSeal } from './ui/seal.js';
import { mountExport } from './ui/export.js';
import { mountDrill } from './ui/drill.js';
import { mountChecklist } from './ui/checklist-ui.js';
import { mountOpenDisk } from './ui/open-disk.js';
import { mountDemo } from './ui/demo.js';
import { getState, subscribe, loadDemoState } from './store.js';

// Check if we're in a browser environment before accessing DOM
const isBrowser = typeof document !== 'undefined';
const app = isBrowser ? document.getElementById('app') : null;

// Nav is built dynamically so demo mode can add its own entry.
function navEntries() {
  const base = [
    { id: 'disk',      label: 'Disk' },
    { id: 'checklist', label: 'Checklist' },
    { id: 'seal',      label: 'Seal' },
    { id: 'export',    label: 'Export' },
    { id: 'drill',     label: 'Drill' },
    { id: 'open',      label: 'Open a Disk' },
  ];
  if (isBrowser && new URLSearchParams(location.search).has('demo')) {
    base.push({ id: 'demo', label: 'Sample Disk' });
  }
  return base;
}

let _currentRoute = '';
let _renderGen = 0; // monotonically increasing; each render() increments it

/** Build the chrome once and return references */
function buildChrome() {
  app.innerHTML = '';

  const header = document.createElement('header');
  header.className = 'app-header';
  header.innerHTML = `
    <div class="app-header__brand" aria-label="LAST DISK home" tabindex="0" role="link">
      <span class="app-header__logo" aria-hidden="true">🖬</span>
      <span>LAST DISK</span>
    </div>
    <nav aria-label="Main navigation">
      <ul class="app-nav" role="list">
        ${navEntries().map(r => `<li><a href="#${r.id}" class="app-nav__link" data-route="${r.id}">${r.label}</a></li>`).join('')}
      </ul>
    </nav>`;
  app.appendChild(header);

  header.querySelector('.app-header__brand').addEventListener('click', () => navigate('disk'));
  header.querySelector('.app-header__brand').addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('disk'); }
  });

  const main = document.createElement('main');
  main.id = 'main-content';
  main.setAttribute('tabindex', '-1');
  app.appendChild(main);

  const footer = document.createElement('footer');
  footer.className = 'app-footer';
  footer.innerHTML = `<p>No network required · No accounts · No recovery if passphrase is lost</p>`;
  app.appendChild(footer);

  return { header, main };
}

let _chrome = null;

function getChrome() {
  if (!_chrome) _chrome = buildChrome();
  return _chrome;
}

/** Mark current nav link */
function markNav(route) {
  document.querySelectorAll('.app-nav__link').forEach(a => {
    const isCurrent = a.dataset.route === route;
    a.setAttribute('aria-current', isCurrent ? 'page' : 'false');
    a.classList.toggle('app-nav__link--active', isCurrent);
  });
}

const MOUNTERS = {
  disk:             mountFloppy,
  checklist:        mountChecklist,
  'checklist-items': (container) => mountItems(container),
  seal:             mountSeal,
  export:           mountExport,
  drill:            mountDrill,
  open:             mountOpenDisk,
  demo:             mountDemo,
};

export function navigate(route) {
  if (!MOUNTERS[route]) route = 'disk';
  if (window.location.hash !== `#${route}`) {
    history.pushState(null, '', `#${route}`);
  }
  render(route);
}

function render(route) {
  if (!MOUNTERS[route]) route = 'disk';
  _currentRoute = route;
  const gen = ++_renderGen; // snapshot generation for this render
  const { main } = getChrome();
  markNav(route);
  // Cancel any live subscriptions from the previous screen before clearing.
  if (main._floppyUnsub) { main._floppyUnsub(); main._floppyUnsub = null; }
  if (main._itemsUnsub)  { main._itemsUnsub();  main._itemsUnsub  = null; }
  if (main._checklistUnsub) { main._checklistUnsub(); main._checklistUnsub = null; }
  main.innerHTML = '';

  // Run the mounter (possibly async) in a detached element, then swap in
  // the result only when this generation is still current.
  const scratch = document.createElement('div');
  const result = MOUNTERS[route](scratch);
  const attach = () => {
    if (gen !== _renderGen) return; // a later render superseded us
    main.innerHTML = '';
    while (scratch.firstChild) main.appendChild(scratch.firstChild);
    // A mounter that subscribes to the store re-renders the element it was given,
    // and that element is the detached scratch div. Drop those subscriptions and
    // re-render this route instead, so store changes reach the visible screen.
    for (const key of ['_floppyUnsub', '_itemsUnsub', '_checklistUnsub']) {
      if (scratch[key]) {
        scratch[key]();
        scratch[key] = null;
        main[key] = subscribe(() => { if (_currentRoute === route) render(route); });
      }
    }
    main.focus({ preventScroll: true });
  };
  if (result && typeof result.then === 'function') {
    result.then(attach);
  } else {
    attach();
  }
}

function handleHash() {
  const hash = location.hash.slice(1) || 'disk';
  render(MOUNTERS[hash] ? hash : 'disk');
}

if (isBrowser) {
  window.addEventListener('popstate', handleHash);
  window.addEventListener('hashchange', handleHash);

  // Inject app-level CSS additions not covered by app.css
  const style = document.createElement('style');
  style.textContent = `
.app-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: var(--space-sm) var(--space-md);
  background: var(--color-surface); border-bottom: 1px solid var(--color-border);
  margin-bottom: var(--space-lg);
}
.app-header__brand { display:flex;align-items:center;gap:.4rem;font-weight:700;cursor:pointer;user-select:none; }
.app-header__logo { font-size:1.4rem; }
.app-nav { display:flex;flex-wrap:wrap;gap:.25rem;list-style:none;margin:0;padding:0; }
.app-nav__link {
  display:block;padding:.35rem .7rem;border-radius:.25rem;
  color:var(--color-text);text-decoration:none;font-size:.9rem;
  transition:background .15s;
}
.app-nav__link:hover, .app-nav__link:focus { background:var(--color-accent);color:#fff;outline:none; }
.app-nav__link--active { background:var(--color-accent);color:#fff; }
.app-footer { text-align:center;font-size:.8rem;color:var(--color-text-secondary);margin-top:var(--space-xl);padding:var(--space-md); }
#main-content { padding: var(--space-md); outline:none; }
`;
  document.head.appendChild(style);

  // Boot
  const isDemo = new URLSearchParams(location.search).has('demo');
  if (isDemo) {
    // Pre-populate the store with demo state so #disk shows the sample disk
    // filled with data. The actual sealed HTM is generated by mountDemo.
    import('./demo/build-demo.js').then(async ({ buildDemoItems }) => {
      const items = await buildDemoItems();
      const sealedDate = new Date().toISOString().split('T')[0];
      loadDemoState(
        { label: 'Sample Family', sealed: true, sealedDate, drillDate: null },
        items.map(it => ({
          id: it.id || `demo-${it.name}`,
          name: it.name,
          type: it.type,
          category: it.category || 'household-id',
          mimeType: it.type,
          data: it.data instanceof Uint8Array ? it.data : new TextEncoder().encode(String(it.data)),
        }))
      );
      // Render the chrome and show the disk screen
      buildChrome();
      handleHash();
    }).catch(() => {
      buildChrome();
      handleHash();
    });
  } else {
    handleHash();
  }
}
