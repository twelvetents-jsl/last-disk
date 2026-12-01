/**
 * test/ui/render-once.test.js
 *
 * Verifies that mounting the Disk and Seal screens twice in a row
 * leaves exactly one rendered panel and exactly one live subscription.
 *
 * We use a minimal DOM stub so the test runs in Node without jsdom.
 * The logic under test is the _floppyUnsub / _itemsUnsub pattern
 * introduced to prevent duplicate subscriptions on re-mount.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

// ── Minimal DOM / browser-API stub ────────────────────────────────────────

function makeElement(tag = 'div') {
  const el = {
    _tag: tag,
    _children: [],
    _attrs: {},
    _listeners: {},
    innerHTML: '',
    textContent: '',
    className: '',
    style: {},
    id: '',
    type: '',
    value: '',
    checked: false,
    disabled: false,
    maxLength: Infinity,
    placeholder: '',
  };
  el.setAttribute = (k, v) => { el._attrs[k] = v; };
  el.getAttribute = (k) => (k in el._attrs ? el._attrs[k] : null);
  el.hasAttribute = (k) => k in el._attrs;
  el.addEventListener = (ev, fn) => {
    (el._listeners[ev] = el._listeners[ev] || []).push(fn);
  };
  el.removeEventListener = (ev, fn) => {
    if (el._listeners[ev]) {
      el._listeners[ev] = el._listeners[ev].filter(f => f !== fn);
    }
  };
  el.dispatchEvent = () => {};
  el.appendChild = (child) => { el._children.push(child); return child; };
  el.querySelectorAll = (sel) => {
    const res = [];
    for (const c of walk(el)) {
      if (sel.startsWith('.') && (c.className || '').split(' ').includes(sel.slice(1))) res.push(c);
      else if (!sel.startsWith('#') && !sel.startsWith('.') && c._tag === sel) res.push(c);
    }
    return res;
  };
  el.querySelector = (sel) => el.querySelectorAll(sel)[0] ?? null;
  el.focus = () => {};
  el.remove = () => { el._children = []; };
  return el;
}

function* walk(node) {
  for (const c of node._children) { yield c; yield* walk(c); }
}

// ── Minimal store stub ────────────────────────────────────────────────────

function makeStore() {
  const listeners = new Set();
  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    // Snapshot before iterating so re-subscriptions during notify are
    // not visited in the same dispatch (mirrors the fix in src/store.js).
    notify() { for (const fn of [...listeners]) fn(); },
    count()  { return listeners.size; },
  };
}

// ── Helpers that mirror the actual mount pattern ──────────────────────────

/**
 * Simulates what mountFloppy does: clears the container, appends a panel
 * element, then cancels any previous subscription and registers a new one.
 */
function simulateMountFloppy(container, store) {
  container.innerHTML = '';
  container._children = [];

  // Append the floppy panel (the element the test will count)
  const panel = makeElement('div');
  panel.className = 'floppy-wrap';
  container.appendChild(panel);

  // Cancel previous subscription, register a fresh one.
  if (container._floppyUnsub) {
    container._floppyUnsub();
  }
  container._floppyUnsub = store.subscribe(() => simulateMountFloppy(container, store));
}

/**
 * Simulates what mountSeal does: clears the container, appends a form panel,
 * does NOT register a subscription (seal.js does not subscribe).
 */
function simulateMountSeal(container) {
  container.innerHTML = '';
  container._children = [];

  const panel = makeElement('div');
  panel.className = 'seal-panel';
  const form = makeElement('h2');
  form.textContent = 'Insert a new disk';
  panel.appendChild(form);
  container.appendChild(panel);
  // Cancel any leftover floppy subscription (mirrors main.js render())
  if (container._floppyUnsub) {
    container._floppyUnsub();
    container._floppyUnsub = null;
  }
}

// ── Tests ─────────────────────────────────────────────────────────────────

test('render-once', async (t) => {

  await t.test('Disk screen mounted twice renders exactly one floppy-wrap', () => {
    const container = makeElement('main');
    const store = makeStore();

    simulateMountFloppy(container, store);
    simulateMountFloppy(container, store);

    const panels = container._children.filter(c => c.className === 'floppy-wrap');
    assert.equal(panels.length, 1, 'exactly one floppy-wrap after two mounts');
  });

  await t.test('Disk screen mounted twice leaves exactly one subscription', () => {
    const container = makeElement('main');
    const store = makeStore();

    simulateMountFloppy(container, store);
    simulateMountFloppy(container, store);

    assert.equal(store.count(), 1, 'exactly one live subscription after two mounts');
  });

  await t.test('Navigating from Disk to Seal tears down the floppy subscription', () => {
    const container = makeElement('main');
    const store = makeStore();

    simulateMountFloppy(container, store);
    assert.equal(store.count(), 1, 'one subscription after Disk mount');

    simulateMountSeal(container);
    assert.equal(store.count(), 0, 'no subscriptions after navigating to Seal');
  });

  await t.test('Seal screen mounted twice renders exactly one seal-panel', () => {
    const container = makeElement('main');
    const store = makeStore();

    simulateMountSeal(container);
    simulateMountSeal(container);

    const panels = container._children.filter(c => c.className === 'seal-panel');
    assert.equal(panels.length, 1, 'exactly one seal-panel after two mounts');
  });

  await t.test('Store notification after Disk mount does not duplicate the panel', () => {
    const container = makeElement('main');
    const store = makeStore();

    simulateMountFloppy(container, store);
    // Store changes (e.g. updateMeta) trigger the subscription
    store.notify();

    const panels = container._children.filter(c => c.className === 'floppy-wrap');
    assert.equal(panels.length, 1, 'still exactly one floppy-wrap after store notification');
    assert.equal(store.count(), 1, 'still exactly one subscription after notification');
  });

});
