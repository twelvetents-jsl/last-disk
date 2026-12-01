/**
 * test/lib/checklist.test.js
 *
 * Tests for checklist progress counting and essential-ticking logic.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CHECKLIST_DATA, firstUnticked } from '../../src/lib/checklist.js';

// ── countEssentials helper (mirrors checklist-ui.js logic) ────────────────

function countEssentials(items) {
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

// ── Tests ─────────────────────────────────────────────────────────────────

test('checklist essentials', async (t) => {

  await t.test('no items → 0 essentials covered', () => {
    assert.equal(countEssentials([]), 0);
  });

  await t.test('item with category but no essential field → 0 covered', () => {
    // Items without an essential field should NOT count toward progress
    const items = [{ category: 'household-id' }];
    assert.equal(countEssentials(items), 0);
  });

  await t.test('item with category + essential → 1 covered', () => {
    const items = [{ category: 'household-id', essential: 'photo-ids' }];
    assert.equal(countEssentials(items), 1);
  });

  await t.test('two items for different essentials in same category → 2 covered', () => {
    const items = [
      { category: 'household-id', essential: 'photo-ids' },
      { category: 'household-id', essential: 'birth-certs' },
    ];
    assert.equal(countEssentials(items), 2);
  });

  await t.test('two items for the same essential → 1 covered (not double-counted)', () => {
    const items = [
      { category: 'household-id', essential: 'photo-ids' },
      { category: 'household-id', essential: 'photo-ids' },
    ];
    assert.equal(countEssentials(items), 1);
  });

  await t.test('covering all 3 household-id essentials → 3 covered', () => {
    const items = [
      { category: 'household-id', essential: 'photo-ids' },
      { category: 'household-id', essential: 'birth-certs' },
      { category: 'household-id', essential: 'ssn-records' },
    ];
    assert.equal(countEssentials(items), 3);
  });

  await t.test('custom categories do not count toward essentials', () => {
    const items = [
      { category: 'planning', essential: 'meeting-place' },
    ];
    assert.equal(countEssentials(items), 0);
  });

});

test('firstUnticked', async (t) => {

  await t.test('returns first essential when none are covered', () => {
    const result = firstUnticked('household-id', []);
    assert.equal(result, 'photo-ids');
  });

  await t.test('skips already-covered essentials', () => {
    const items = [{ category: 'household-id', essential: 'photo-ids' }];
    assert.equal(firstUnticked('household-id', items), 'birth-certs');
  });

  await t.test('returns null when all essentials are covered', () => {
    const items = [
      { category: 'household-id', essential: 'photo-ids' },
      { category: 'household-id', essential: 'birth-certs' },
      { category: 'household-id', essential: 'ssn-records' },
    ];
    assert.equal(firstUnticked('household-id', items), null);
  });

  await t.test('ignores items in a different category', () => {
    const items = [{ category: 'financial', essential: 'photo-ids' }];
    // The 'photo-ids' essential belongs to household-id, not financial, so
    // household-id's first unticked should still be photo-ids.
    assert.equal(firstUnticked('household-id', items), 'photo-ids');
  });

  await t.test('returns null for unknown category', () => {
    assert.equal(firstUnticked('nonexistent', []), null);
  });

  await t.test('works across categories — financial first unticked', () => {
    assert.equal(firstUnticked('financial', []), 'housing-payments');
  });

});
