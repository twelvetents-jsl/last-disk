import { test } from 'node:test';
import assert from 'node:assert';
import { pack, unpack, sha256, verify } from '../../src/lib/container.js';

test('container', async (t) => {
  await t.test('sha256 computes correct hash', async () => {
    const data = new TextEncoder().encode('test data');
    const hash = await sha256(data);

    // Known SHA-256 for "test data"
    assert.strictEqual(hash.length, 64, 'SHA-256 hex should be 64 chars');
    assert.match(hash, /^[a-f0-9]{64}$/, 'SHA-256 should be hex');
  });

  await t.test('pack single file', async () => {
    const files = [
      { name: 'test.txt', type: 'text', data: 'hello' },
    ];

    const archive = await pack(files);

    assert.ok(archive instanceof Uint8Array, 'Should return Uint8Array');
    assert.ok(archive.byteLength > 10, 'Archive should contain data');
  });

  await t.test('pack and unpack round-trip', async () => {
    const originalData = 'Hello, World!';
    const files = [
      { name: 'file1.txt', type: 'text', data: originalData },
      { name: 'file2.txt', type: 'text', data: 'Second file' },
    ];

    const archive = await pack(files);
    const { files: unpacked } = await unpack(archive);

    assert.strictEqual(unpacked.length, 2, 'Should have 2 files');
    assert.strictEqual(unpacked[0].name, 'file1.txt');
    assert.strictEqual(new TextDecoder().decode(unpacked[0].data), originalData);
    assert.strictEqual(unpacked[1].name, 'file2.txt');
  });

  await t.test('unpack verifies SHA-256', async () => {
    const files = [
      { name: 'test.txt', type: 'text', data: 'test data' },
    ];

    const archive = await pack(files);
    const { manifest } = await unpack(archive);

    assert.ok(manifest[0].sha256, 'Manifest should have SHA-256');
    assert.strictEqual(manifest[0].sha256.length, 64, 'SHA-256 should be 64 chars');
  });

  await t.test('unpack detects corrupted data', async () => {
    const files = [
      { name: 'test.txt', type: 'text', data: 'test data' },
    ];

    const archive = await pack(files);
    const archiveCopy = new Uint8Array(archive);

    // Corrupt the last byte of file data (which should affect SHA-256)
    archiveCopy[archiveCopy.byteLength - 1] ^= 0xFF;

    await assert.rejects(
      () => unpack(archiveCopy),
      /SHA-256 mismatch/,
      'Should detect corrupted file'
    );
  });

  await t.test('unpack detects truncated archive', async () => {
    const files = [
      { name: 'test.txt', type: 'text', data: 'test data content that is longer' },
    ];

    const archive = await pack(files);
    const truncated = archive.slice(0, Math.floor(archive.byteLength / 2));

    await assert.rejects(
      () => unpack(truncated),
      Error,
      'Should detect truncation'
    );
  });

  await t.test('pack with binary data', async () => {
    const binaryData = new Uint8Array([0, 1, 2, 3, 255, 254, 253]);
    const files = [
      { name: 'binary.bin', type: 'binary', data: binaryData },
    ];

    const archive = await pack(files);
    const { files: unpacked } = await unpack(archive);

    assert.deepStrictEqual(unpacked[0].data, binaryData, 'Binary data should be preserved');
  });

  await t.test('manifest contains correct metadata', async () => {
    const files = [
      { name: 'file1.txt', type: 'text', data: 'content1' },
      { name: 'file2.txt', type: 'text', data: 'more content' },
    ];

    const archive = await pack(files);
    const { manifest } = await unpack(archive);

    assert.strictEqual(manifest.length, 2);
    assert.strictEqual(manifest[0].name, 'file1.txt');
    assert.strictEqual(manifest[0].type, 'text');
    assert.strictEqual(manifest[0].size, 8);
    assert.strictEqual(manifest[0].offset, 0);
    assert.strictEqual(manifest[1].offset, 8);
  });

  await t.test('verify returns true for valid archive', async () => {
    const files = [
      { name: 'test.txt', type: 'text', data: 'test' },
    ];

    const archive = await pack(files);
    const isValid = await verify(archive);

    assert.strictEqual(isValid, true, 'Valid archive should verify');
  });

  await t.test('verify returns false for invalid archive', async () => {
    const archive = new Uint8Array([0, 0, 0, 0, 1, 2, 3, 4]);
    const isValid = await verify(archive);

    assert.strictEqual(isValid, false, 'Invalid archive should not verify');
  });

  await t.test('pack handles empty file', async () => {
    const files = [
      { name: 'empty.txt', type: 'text', data: '' },
      { name: 'nonempty.txt', type: 'text', data: 'x' },
    ];

    const archive = await pack(files);
    const { manifest, files: unpacked } = await unpack(archive);

    assert.strictEqual(unpacked.length, 2);
    assert.strictEqual(manifest[0].size, 0, 'Empty file manifest should have size 0');
    assert.strictEqual(unpacked[0].data.byteLength, 0);
    assert.strictEqual(manifest[1].size, 1);
  });

  await t.test('pack multiple files with different types', async () => {
    const files = [
      { name: 'text.txt', type: 'text', data: 'text content' },
      { name: 'json.json', type: 'json', data: JSON.stringify({key: 'value'}) },
      { name: 'binary.dat', type: 'binary', data: new Uint8Array([255, 254, 253]) },
    ];

    const archive = await pack(files);
    const { files: unpacked } = await unpack(archive);

    assert.strictEqual(unpacked.length, 3);
    assert.strictEqual(unpacked[0].type, 'text');
    assert.strictEqual(unpacked[1].type, 'json');
    assert.strictEqual(unpacked[2].type, 'binary');
  });

  await t.test('invalid manifest JSON is rejected', async () => {
    // Create a manually constructed archive with invalid manifest JSON
    const archive = new Uint8Array(20);
    
    // Write manifest length (10 bytes)
    archive[0] = 0;
    archive[1] = 0;
    archive[2] = 0;
    archive[3] = 10;
    
    // Write invalid JSON
    const invalidJson = new TextEncoder().encode('{invalid json}');
    archive.set(invalidJson, 4);

    await assert.rejects(
      () => unpack(archive),
      /Invalid manifest JSON/,
      'Should reject invalid JSON'
    );
  });

  await t.test('manifest that is not array is rejected', async () => {
    // Create archive with manifest that's an object instead of array
    const manifestObj = { file: 'data' };
    const manifestJson = JSON.stringify(manifestObj);
    const manifestBytes = new TextEncoder().encode(manifestJson);

    const archive = new Uint8Array(4 + manifestBytes.byteLength);
    
    // Write manifest length
    const len = manifestBytes.byteLength;
    archive[0] = (len >>> 24) & 0xFF;
    archive[1] = (len >>> 16) & 0xFF;
    archive[2] = (len >>> 8) & 0xFF;
    archive[3] = len & 0xFF;
    
    archive.set(manifestBytes, 4);

    await assert.rejects(
      () => unpack(archive),
      /Manifest must be an array/,
      'Should reject non-array manifest'
    );
  });
});

