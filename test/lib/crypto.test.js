import { test } from 'node:test';
import assert from 'node:assert';
import { deriveKey, seal, open, openWith, OpenError, sealWith } from '../../src/lib/crypto.js';
import { sealLowIter } from '../support/lowiter.js';

test('crypto', async (t) => {
  await t.test('deriveKey with valid parameters', async () => {
    const passphrase = 'test passphrase';
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iterations = 600_000;

    const key = await deriveKey(passphrase, salt, iterations);

    assert.ok(key instanceof CryptoKey, 'Should return a CryptoKey');
    assert.strictEqual(key.type, 'secret', 'Should be a secret key');
  });

  await t.test('deriveKey rejects iterations below minimum', async () => {
    const passphrase = 'test passphrase';
    const salt = crypto.getRandomValues(new Uint8Array(16));

    await assert.rejects(
      () => deriveKey(passphrase, salt, 599_999),
      /Iterations must be between/,
      'Should reject iterations < 600,000'
    );
  });

  await t.test('deriveKey rejects iterations above maximum', async () => {
    const passphrase = 'test passphrase';
    const salt = crypto.getRandomValues(new Uint8Array(16));

    await assert.rejects(
      () => deriveKey(passphrase, salt, 10_000_001),
      /Iterations must be between/,
      'Should reject iterations > 10,000,000'
    );
  });

  await t.test('deriveKey rejects invalid salt length', async () => {
    const passphrase = 'test passphrase';
    const badSalt = crypto.getRandomValues(new Uint8Array(8)); // Wrong length

    await assert.rejects(
      () => deriveKey(passphrase, badSalt, 600_000),
      /Salt must be 16 bytes/,
      'Should reject salt != 16 bytes'
    );
  });

  await t.test('seal and open round-trip', async () => {
    const plaintext = new TextEncoder().encode('test data');
    const passphrase = 'test passphrase';

    const container = await sealLowIter(plaintext, passphrase);

    assert.ok(container instanceof Uint8Array, 'seal should return Uint8Array');
    assert.ok(container.byteLength > 0, 'container should have content');

    // Use openWith for test containers with low iterations
    const decrypted = await openWith(container, passphrase);

    assert.deepStrictEqual(decrypted, plaintext, 'Decrypted data should match plaintext');
  });

  await t.test('open rejects wrong passphrase', async () => {
    const plaintext = new TextEncoder().encode('test data');
    const correctPassphrase = 'correct';
    const wrongPassphrase = 'incorrect';

    const container = await sealLowIter(plaintext, correctPassphrase);

    // Use openWith for test containers
    await assert.rejects(
      () => openWith(container, wrongPassphrase),
      OpenError,
      'Should throw OpenError for wrong passphrase'
    );
  });

  await t.test('open rejects corrupted container', async () => {
    const plaintext = new TextEncoder().encode('test data');
    const passphrase = 'test';

    const container = await sealLowIter(plaintext, passphrase);

    // Corrupt a byte in the ciphertext
    container[40] ^= 0xFF;

    // Use openWith for test containers
    await assert.rejects(
      () => openWith(container, passphrase),
      OpenError,
      'Should throw OpenError for corrupted container'
    );
  });

  await t.test('open rejects invalid magic', async () => {
    // Create a minimal invalid container with wrong magic
    const badContainer = new Uint8Array(50);
    badContainer.set(new TextEncoder().encode('XXXX')); // Wrong magic

    await assert.rejects(
      () => open(badContainer, 'any passphrase'),
      OpenError,
      'Should throw OpenError for invalid magic'
    );
  });

  await t.test('seal produces LDSK v1 format', async () => {
    const plaintext = new TextEncoder().encode('test');
    const passphrase = 'test';

    const container = await sealLowIter(plaintext, passphrase);

    // Check magic "LDSK"
    const magic = new TextDecoder().decode(container.slice(0, 4));
    assert.strictEqual(magic, 'LDSK', 'Magic should be LDSK');

    // Check version
    assert.strictEqual(container[4], 1, 'Version should be 1');

    // Check KDF algorithm
    assert.strictEqual(container[5], 1, 'KDF should be 1 (PBKDF2-SHA256)');

    // Verify we can open it with openWith (test-safe)
    const decrypted = await openWith(container, passphrase);
    assert.ok(decrypted instanceof Uint8Array);
  });

  await t.test('seal generates unique salt for each call', async () => {
    const plaintext = new TextEncoder().encode('test');
    const passphrase = 'test';

    const container1 = await sealLowIter(plaintext, passphrase);
    const container2 = await sealLowIter(plaintext, passphrase);

    // Extract salt (at offset 6, 16 bytes)
    const salt1 = container1.slice(6, 22);
    const salt2 = container2.slice(6, 22);

    assert.notDeepStrictEqual(salt1, salt2, 'Each seal should use a unique salt');

    // Verify both can be opened
    const d1 = await openWith(container1, passphrase);
    const d2 = await openWith(container2, passphrase);
    assert.deepStrictEqual(d1, plaintext);
    assert.deepStrictEqual(d2, plaintext);
  });

  await t.test('seal generates unique IV for each call', async () => {
    const plaintext = new TextEncoder().encode('test');
    const passphrase = 'test';

    const container1 = await sealLowIter(plaintext, passphrase);
    const container2 = await sealLowIter(plaintext, passphrase);

    // Extract IV (at offset 22, 12 bytes)
    const iv1 = container1.slice(22, 34);
    const iv2 = container2.slice(22, 34);

    assert.notDeepStrictEqual(iv1, iv2, 'Each seal should use a unique IV');

    // Verify both can be opened
    const d1 = await openWith(container1, passphrase);
    const d2 = await openWith(container2, passphrase);
    assert.deepStrictEqual(d1, plaintext);
    assert.deepStrictEqual(d2, plaintext);
  });

  await t.test('OpenError is thrown for all decryption failures', async () => {
    const container = new Uint8Array([0x4C, 0x44, 0x53, 0x4B]); // Just "LDSK"

    try {
      await open(container, 'any');
      assert.fail('Should have thrown OpenError');
    } catch (err) {
      assert.strictEqual(err.name, 'OpenError', 'Error should be OpenError');
      assert.strictEqual(
        err.message,
        'Wrong passphrase or damaged disk.',
        'Error message should be generic'
      );
    }
  });

  await t.test('seal with custom iterations (test only)', async () => {
    const plaintext = new TextEncoder().encode('test');
    const passphrase = 'test';

    // sealWith is for test use only
    const container = await sealWith(plaintext, passphrase, { iterations: 1000 });

    assert.ok(container instanceof Uint8Array, 'Should return container');

    // Extract iterations from header (at offset 6, big-endian u32)
    const iterations =
      (container[6] << 24) | (container[7] << 16) | (container[8] << 8) | container[9];

    assert.strictEqual(iterations, 1000, 'Should have stored custom iterations');

    // Verify we can open it with openWith
    const decrypted = await openWith(container, passphrase);
    assert.deepStrictEqual(decrypted, plaintext);
  });

  await t.test('header tampering causes decryption failure (AAD protection)', async () => {
    const plaintext = new TextEncoder().encode('sensitive data');
    const passphrase = 'test';

    const container = await sealLowIter(plaintext, passphrase);

    // Test tampering with magic (offset 0-3)
    const tampered1 = container.slice();
    tampered1[0] ^= 0xFF;
    await assert.rejects(
      () => openWith(tampered1, passphrase),
      OpenError,
      'Tampering with magic should fail'
    );

    // Test tampering with version (offset 4)
    const tampered2 = container.slice();
    tampered2[4] ^= 0xFF;
    await assert.rejects(
      () => openWith(tampered2, passphrase),
      OpenError,
      'Tampering with version should fail'
    );

    // Test tampering with salt (offset 6-21)
    const tampered3 = container.slice();
    tampered3[12] ^= 0xFF;
    await assert.rejects(
      () => openWith(tampered3, passphrase),
      OpenError,
      'Tampering with salt should fail'
    );

    // Test tampering with IV (offset 22-33)
    const tampered4 = container.slice();
    tampered4[28] ^= 0xFF;
    await assert.rejects(
      () => openWith(tampered4, passphrase),
      OpenError,
      'Tampering with IV should fail'
    );

    // Verify original can still be opened
    const decrypted = await openWith(container, passphrase);
    assert.deepStrictEqual(decrypted, plaintext, 'Original container should still open');
  });
});
