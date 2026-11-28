import { test } from 'node:test';
import assert from 'node:assert';
import { findFit, qualityDecrease, scaleDecrease } from '../../src/lib/fit.js';

test('fit', async (t) => {
  await t.test('findFit with mock size function', async () => {
    // Mock size function: returns size based on scale and quality
    const getSize = async (scale, quality) => {
      return Math.round((2000 * (scale / 1600)) * quality);
    };

    const result = await findFit({
      currentScale: 1600,
      currentQuality: 1.0,
      targetBytes: 50_000,
      getSize,
      mode: 'photocopy',
    });

    assert.ok(result !== null, 'Should find a fit');
    assert.ok(result.bytes <= 50_000, 'Result should fit within target');
  });

  await t.test('findFit returns null if cannot fit', async () => {
    // Mock that always returns too large
    const getSize = async () => 1_000_000;

    const result = await findFit({
      currentScale: 1600,
      currentQuality: 1.0,
      targetBytes: 50_000,
      getSize,
      mode: 'photocopy',
    });

    assert.strictEqual(result, null, 'Should return null when cannot fit');
  });

  await t.test('findFit reduces quality when needed', async () => {
    let callCount = 0;
    const getSize = async (scale, quality) => {
      callCount++;
      // Returns progressively smaller sizes as quality decreases
      return Math.round(100_000 * quality);
    };

    const result = await findFit({
      currentScale: 1600,
      currentQuality: 1.0,
      targetBytes: 50_000,
      getSize,
      mode: 'photocopy',
    });

    assert.ok(result !== null, 'Should find a fit');
    assert.ok(result.quality < 1.0, 'Should reduce quality');
    assert.ok(callCount > 1, 'Should call getSize multiple times');
  });

  await t.test('qualityDecrease calculates reduction', () => {
    // If current is 10K and target is 5K, we need 50% reduction
    const decrease = qualityDecrease(10_000, 5_000);
    assert.ok(decrease > 0 && decrease < 1, 'Should return reasonable decrease');
  });

  await t.test('scaleDecrease calculates reduction', () => {
    const decrease = scaleDecrease(10_000, 5_000);
    assert.ok(decrease > 0, 'Should return positive decrease');
  });

  await t.test('findFit respects minimum scale (photocopy mode)', async () => {
    const getSize = async (scale) => {
      // Return huge size to force scale reduction
      return 100_000_000;
    };

    const result = await findFit({
      currentScale: 2000,
      currentQuality: 1.0,
      targetBytes: 50_000,
      getSize,
      mode: 'photocopy',
    });

    // Should eventually hit minimum and return null
    assert.strictEqual(result, null, 'Should return null when min scale reached');
  });

  await t.test('findFit respects minimum scale (photo mode)', async () => {
    const getSize = async (scale) => {
      return 100_000_000;
    };

    const result = await findFit({
      currentScale: 1500,
      currentQuality: 1.0,
      targetBytes: 50_000,
      getSize,
      mode: 'photo',
    });

    assert.strictEqual(result, null, 'Should return null when min scale reached');
  });

  await t.test('qualityDecrease is 0 for exact fit', () => {
    const decrease = qualityDecrease(1000, 1000);
    assert.strictEqual(decrease, 0, 'Should be 0 for exact fit');
  });

  await t.test('scaleDecrease is minimum for exact fit', () => {
    const decrease = scaleDecrease(1000, 1000);
    assert.strictEqual(decrease, 100, 'Should be minimum (100) for exact fit');
  });
});
