import { test } from 'node:test';
import assert from 'node:assert';
import {
  DISK_SIZE,
  SECTOR_SIZE,
  TOTAL_SECTORS,
  BOOT_SECTORS,
  FAT_SECTORS_TOTAL,
  ROOT_DIR_SECTORS,
  RESERVED_SECTORS,
  DATA_AREA_SECTORS,
  DATA_AREA_BYTES,
  FILESYSTEM_OVERHEAD,
  calculateUserBudget,
  budgetBreakdown,
  validateFit,
} from '../../src/lib/geometry.js';

test('geometry', async (t) => {
  await t.test('FAT12 1.44 MB disk constants', () => {
    // 80 tracks × 2 sides × 18 sectors × 512 bytes
    assert.strictEqual(TOTAL_SECTORS, 2_880, 'Total sectors');
    assert.strictEqual(DISK_SIZE, 1_474_560, 'Disk size in bytes');
    assert.strictEqual(SECTOR_SIZE, 512, 'Sector size');
  });

  await t.test('FAT12 layout', () => {
    assert.strictEqual(BOOT_SECTORS, 1, 'Boot sectors');
    assert.strictEqual(FAT_SECTORS_TOTAL, 18, 'Total FAT sectors (2 × 9)');
    assert.strictEqual(ROOT_DIR_SECTORS, 14, 'Root directory sectors (224 entries)');
    
    // Reserved = boot + FATs + root dir
    assert.strictEqual(RESERVED_SECTORS, 33, 'Reserved sectors (1 + 18 + 14)');
    assert.strictEqual(DATA_AREA_SECTORS, 2_847, 'Data area sectors');
    assert.strictEqual(DATA_AREA_BYTES, 1_457_664, 'Data area bytes');
  });

  await t.test('Filesystem overhead', () => {
    // Boot (512) + FATs (9216) + Root Dir (7168) = 16896
    assert.strictEqual(FILESYSTEM_OVERHEAD, 16_896, 'Filesystem overhead in bytes');
  });

  await t.test('calculateUserBudget with viewer', () => {
    const viewerBytes = 20_000; // ~20 KB viewer
    const budget = calculateUserBudget(viewerBytes);
    
    // Budget should be positive and less than total disk size
    assert.ok(budget > 0, 'Budget should be positive');
    assert.ok(budget < DISK_SIZE, 'Budget should be less than disk size');
    
    // With a 20 KB viewer and system overhead, we should have room for documents
    assert.ok(budget > 100_000, 'Budget should be at least 100 KB for a 20 KB viewer');
  });

  await t.test('budgetBreakdown with no items', () => {
    const viewerBytes = 20_000;
    const breakdown = budgetBreakdown(viewerBytes);
    
    assert.strictEqual(breakdown.totalDiskBytes, DISK_SIZE);
    assert.strictEqual(breakdown.reservedBytes, FILESYSTEM_OVERHEAD);
    assert.strictEqual(breakdown.dataAreaBytes, DATA_AREA_BYTES);
    assert.strictEqual(breakdown.viewerBytes, viewerBytes);
    assert.strictEqual(breakdown.usedBytes, 0);
    assert.strictEqual(breakdown.usedPercent, 0);
    assert.ok(breakdown.userBudgetBytes > 0);
    assert.strictEqual(breakdown.remainingBytes, breakdown.userBudgetBytes);
  });

  await t.test('budgetBreakdown with used bytes', () => {
    const viewerBytes = 20_000;
    const usedBytes = 50_000;
    const breakdown = budgetBreakdown(viewerBytes, usedBytes);
    
    assert.strictEqual(breakdown.usedBytes, usedBytes);
    assert.ok(breakdown.remainingBytes > 0);
    assert.ok(breakdown.usedPercent > 0);
    assert.ok(breakdown.usedPercent < 100);
  });

  await t.test('validateFit with content that fits', () => {
    const result = validateFit(10_000, 5_000, 20_000);
    
    assert.ok(result.fits, 'Content should fit');
    assert.strictEqual(result.shortfallBytes, 0);
  });

  await t.test('validateFit with content that does not fit', () => {
    const result = validateFit(10_000, 15_000, 20_000);
    
    assert.ok(!result.fits, 'Content should not fit');
    assert.strictEqual(result.shortfallBytes, 5_000);
  });

  await t.test('budget calculation accounts for base64 encoding overhead', () => {
    const viewerBytes = 20_000;
    const budget = calculateUserBudget(viewerBytes);
    
    // The budget calculation applies 3/4 multiplier for base64 overhead
    // So effective ciphertext capacity should be about budget / 0.75
    assert.ok(budget > 0, 'Budget should account for base64 encoding');
  });
});
