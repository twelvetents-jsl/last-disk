import { test } from 'node:test';
import assert from 'node:assert';
import {
  CHECKLIST_DATA,
  createProgress,
  updateProgress,
  getOverallProgress,
  findCategory,
  findItem,
} from '../../src/lib/checklist.js';

test('checklist', async (t) => {
  await t.test('CHECKLIST_DATA has expected categories', () => {
    assert.strictEqual(CHECKLIST_DATA.length, 6, 'Should have 6 categories');

    const categoryIds = CHECKLIST_DATA.map(c => c.id);
    assert.ok(categoryIds.includes('household-id'));
    assert.ok(categoryIds.includes('financial'));
    assert.ok(categoryIds.includes('medical'));
    assert.ok(categoryIds.includes('contacts'));
    assert.ok(categoryIds.includes('planning'));
    assert.ok(categoryIds.includes('inventory'));
  });

  await t.test('CHECKLIST_DATA has correct item counts', () => {
    const household = CHECKLIST_DATA.find(c => c.id === 'household-id');
    assert.strictEqual(household.items.length, 3);

    const financial = CHECKLIST_DATA.find(c => c.id === 'financial');
    assert.strictEqual(financial.items.length, 4);

    const medical = CHECKLIST_DATA.find(c => c.id === 'medical');
    assert.strictEqual(medical.items.length, 4);

    const contacts = CHECKLIST_DATA.find(c => c.id === 'contacts');
    assert.strictEqual(contacts.items.length, 4);
  });

  await t.test('createProgress initializes correctly', () => {
    const progress = createProgress();

    assert.ok(progress['household-id']);
    assert.strictEqual(progress['household-id'].completed, 0);
    assert.strictEqual(progress['household-id'].total, 3);
  });

  await t.test('updateProgress increments completed', () => {
    let progress = createProgress();

    progress = updateProgress(progress, 'household-id', true);
    assert.strictEqual(progress['household-id'].completed, 1);

    progress = updateProgress(progress, 'household-id', true);
    assert.strictEqual(progress['household-id'].completed, 2);
  });

  await t.test('updateProgress decrements completed', () => {
    let progress = createProgress();
    progress['household-id'].completed = 2;

    progress = updateProgress(progress, 'household-id', false);
    assert.strictEqual(progress['household-id'].completed, 1);
  });

  await t.test('updateProgress respects bounds', () => {
    let progress = createProgress();

    // Try to go below 0
    progress = updateProgress(progress, 'household-id', false);
    assert.strictEqual(progress['household-id'].completed, 0);

    // Try to go above total
    for (let i = 0; i < 10; i++) {
      progress = updateProgress(progress, 'household-id', true);
    }
    assert.strictEqual(progress['household-id'].completed, 3);
  });

  await t.test('getOverallProgress calculates percentage', () => {
    const progress = createProgress();

    // All empty
    assert.strictEqual(getOverallProgress(progress), 0);

    // Partial
    progress['household-id'].completed = 1;
    const percentPartial = getOverallProgress(progress);
    assert.ok(percentPartial > 0 && percentPartial < 100);

    // All complete
    for (const categoryId in progress) {
      progress[categoryId].completed = progress[categoryId].total;
    }
    assert.strictEqual(getOverallProgress(progress), 100);
  });

  await t.test('findCategory returns correct category', () => {
    const result = findCategory('household-id');

    assert.ok(result);
    assert.strictEqual(result.title, 'Household Identification');
  });

  await t.test('findCategory returns null for missing', () => {
    const result = findCategory('nonexistent');

    assert.strictEqual(result, null);
  });

  await t.test('findItem returns correct item', () => {
    const result = findItem('household-id', 'photo-ids');

    assert.ok(result);
    assert.strictEqual(result.title, 'Photo IDs');
  });

  await t.test('findItem returns null for missing category', () => {
    const result = findItem('nonexistent', 'photo-ids');

    assert.strictEqual(result, null);
  });

  await t.test('findItem returns null for missing item', () => {
    const result = findItem('household-id', 'nonexistent');

    assert.strictEqual(result, null);
  });

  await t.test('custom categories are marked', () => {
    const planning = findCategory('planning');
    assert.strictEqual(planning.isCustom, true);

    const inventory = findCategory('inventory');
    assert.strictEqual(inventory.isCustom, true);

    const household = findCategory('household-id');
    assert.ok(!household.isCustom);
  });

  await t.test('all items have required fields', () => {
    for (const category of CHECKLIST_DATA) {
      assert.ok(category.id);
      assert.ok(category.title);
      assert.ok(category.items);

      for (const item of category.items) {
        assert.ok(item.id);
        assert.ok(item.title);
        assert.ok(item.description);
      }
    }
  });

  await t.test('total items count is 20', () => {
    let totalItems = 0;
    for (const category of CHECKLIST_DATA) {
      totalItems += category.items.length;
    }

    assert.strictEqual(totalItems, 20, 'Should have 20 total items');
  });
});
