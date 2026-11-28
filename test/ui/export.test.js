import { test } from 'node:test';
import assert from 'node:assert';
import { validateExport, calculateExportSize } from '../../src/ui/export.js';

test('export', async (t) => {
  await t.test('validateExport accepts valid params', () => {
    const result = validateExport({
      items: [{ name: 'test.txt', data: 'content' }],
      passphrase: 'my-secure-passphrase',
      familyName: 'Sample Family',
    });

    assert.strictEqual(result.valid, true);
    assert.deepStrictEqual(result.errors, []);
  });

  await t.test('validateExport rejects empty items', () => {
    const result = validateExport({
      items: [],
      passphrase: 'passphrase',
      familyName: 'Family',
    });

    assert.strictEqual(result.valid, false);
    assert.ok(result.errors.length > 0);
  });

  await t.test('validateExport rejects short passphrase', () => {
    const result = validateExport({
      items: [{ name: 'test.txt', data: 'content' }],
      passphrase: 'short',
      familyName: 'Family',
    });

    assert.strictEqual(result.valid, false);
    assert.match(result.errors[0], /passphrase/i);
  });

  await t.test('validateExport rejects missing family name', () => {
    const result = validateExport({
      items: [{ name: 'test.txt', data: 'content' }],
      passphrase: 'long-passphrase',
      familyName: '',
    });

    assert.strictEqual(result.valid, false);
    assert.match(result.errors[0], /family/i);
  });

  await t.test('calculateExportSize returns reasonable values', () => {
    const items = [
      { name: 'file1.txt', data: new Uint8Array(1000) },
      { name: 'file2.txt', data: new Uint8Array(2000) },
    ];

    const sizes = calculateExportSize(items);

    assert.ok(sizes.archiveBytes > 3000, 'Archive should be at least item sizes');
    assert.ok(sizes.containerBytes >= sizes.archiveBytes, 'Container should be >= archive');
    assert.strictEqual(sizes.imgBytes, 1_474_560, 'IMG should always be 1.44 MB');
  });

  await t.test('calculateExportSize handles empty items', () => {
    const sizes = calculateExportSize([]);

    assert.ok(sizes.archiveBytes >= 0);
    assert.ok(sizes.containerBytes >= 0);
    assert.strictEqual(sizes.imgBytes, 1_474_560);
  });

  await t.test('calculateExportSize scales with item count', () => {
    const small = calculateExportSize([{ name: 'a.txt', data: 'x' }]);
    const large = calculateExportSize([
      { name: 'a.txt', data: new Uint8Array(10_000) },
      { name: 'b.txt', data: new Uint8Array(10_000) },
    ]);

    assert.ok(large.archiveBytes > small.archiveBytes);
  });
});
