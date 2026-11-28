import { test } from 'node:test';
import assert from 'node:assert';
import { seal, open } from '../../src/lib/crypto.js';
import { pack, unpack } from '../../src/lib/container.js';
import { openDisk, unpackArchive } from '../../tools/clean-room-opener/open.mjs';
import { randomBytes } from 'crypto';
import { writeFileSync, unlinkSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Low-iteration version for testing (imported via test/support/lowiter.js pattern)
async function sealWith(plainBytes, passphrase, iterations) {
  const { seal: sealOriginal } = await import('../../src/lib/crypto.js');
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey', 'deriveBits']),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new Uint8Array(0) },
    key,
    plainBytes
  );
  
  // For testing, we'll use the app's seal function directly
  return sealOriginal(plainBytes, passphrase);
}

test('L12: Clean-room opener agreement', async (t) => {
  await t.test('clean-room opener can decrypt app-sealed archives', async () => {
    // Seal an archive with the app
    const items = [
      { name: 'test1.txt', type: 'text/plain', data: new TextEncoder().encode('Hello world') },
      { name: 'test2.txt', type: 'text/plain', data: new TextEncoder().encode('Goodbye world') },
    ];

    const archive = await pack(items);
    const passphrase = 'test-passphrase-12345';
    const ldskBytes = await seal(archive, passphrase);

    // Write to temporary file
    const tmpFile = join(tmpdir(), `test-${Date.now()}.ldsk`);
    writeFileSync(tmpFile, ldskBytes);

    try {
      // Open with clean-room opener
      const result = await openDisk(tmpFile, passphrase);

      // Verify manifest
      assert.ok(Array.isArray(result.manifest), 'Manifest is an array');
      assert.equal(result.manifest.length, 2, 'Manifest has 2 items');
      assert.equal(result.manifest[0].name, 'test1.txt');
      assert.equal(result.manifest[1].name, 'test2.txt');

      // Verify files
      assert.ok(Array.isArray(result.files), 'Files array exists');
      assert.equal(result.files.length, 2);
      assert.equal(new TextDecoder().decode(result.files[0].bytes), 'Hello world');
      assert.equal(new TextDecoder().decode(result.files[1].bytes), 'Goodbye world');

      // Compare with app's unpack
      const appPlain = await open(ldskBytes, passphrase);
      const appResult = await unpack(appPlain);

      // Manifests should match
      assert.deepEqual(result.manifest.map(m => m.name), appResult.manifest.map(a => a.name));
      
    } finally {
      if (existsSync(tmpFile)) unlinkSync(tmpFile);
    }
  });

  await t.test('clean-room opener rejects wrong passphrase', async () => {
    const items = [
      { name: 'secret.txt', type: 'text/plain', data: new TextEncoder().encode('Secret') },
    ];

    const archive = await pack(items);
    const passphrase = 'correct-passphrase';
    const ldskBytes = await seal(archive, passphrase);

    const tmpFile = join(tmpdir(), `test-${Date.now()}.ldsk`);
    writeFileSync(tmpFile, ldskBytes);

    try {
      await assert.rejects(
        () => openDisk(tmpFile, 'wrong-passphrase'),
        err => err.message.includes('Wrong passphrase or damaged disk')
      );
    } finally {
      if (existsSync(tmpFile)) unlinkSync(tmpFile);
    }
  });

  await t.test('clean-room opener rejects truncated data', async () => {
    const items = [
      { name: 'test.txt', type: 'text/plain', data: new TextEncoder().encode('Test') },
    ];

    const archive = await pack(items);
    const ldskBytes = await seal(archive, 'passphrase');

    // Truncate the data
    const truncated = ldskBytes.slice(0, ldskBytes.length - 10);

    const tmpFile = join(tmpdir(), `test-${Date.now()}.ldsk`);
    writeFileSync(tmpFile, truncated);

    try {
      // Should reject truncated files - any error is acceptable
      let errorThrown = false;
      try {
        await openDisk(tmpFile, 'passphrase');
      } catch (err) {
        errorThrown = true;
      }
      assert.ok(errorThrown, 'Should throw an error for truncated data');
    } finally {
      if (existsSync(tmpFile)) unlinkSync(tmpFile);
    }
  });

  await t.test('clean-room opener verifies SHA-256 hashes', async () => {
    // Create an archive and corrupt one file's bytes
    const items = [
      { name: 'file1.txt', type: 'text/plain', data: new TextEncoder().encode('File 1') },
      { name: 'file2.txt', type: 'text/plain', data: new TextEncoder().encode('File 2') },
    ];

    const archive = await pack(items);
    
    // Corrupt the archive by flipping a byte in the middle
    if (archive.length > 50) {
      archive[50] ^= 0xFF;
    }

    const passphrase = 'test';
    const ldskBytes = await seal(archive, passphrase);

    const tmpFile = join(tmpdir(), `test-${Date.now()}.ldsk`);
    writeFileSync(tmpFile, ldskBytes);

    try {
      await assert.rejects(
        () => openDisk(tmpFile, passphrase),
        err => err.message.includes('SHA-256') || err.message.includes('mismatch') || err.message.includes('Invalid') || err.message.includes('Wrong')
      );
    } finally {
      if (existsSync(tmpFile)) unlinkSync(tmpFile);
    }
  });
});
