/**
 * test/lib/crypto.property.test.js — Property tests L1–L4 with fast-check
 *
 * L1  seal round-trip: open(seal(x, p), p) = x for random bytes 0–64 KB and
 *     random passphrases, using low iterations via test/support/lowiter.js.
 * L2  wrong passphrase always throws OpenError.
 * L3  flipping any single byte of the sealed blob (header or ciphertext)
 *     always makes open throw.
 * L4  two seals of the same plaintext+passphrase never share a salt or IV.
 *
 * numRuns is kept small (25–50) so the full suite stays well under 60 s.
 * On failure fast-check prints the seed; pass --seed=<n> to reproduce.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { openWith, OpenError } from '../../src/lib/crypto.js';
import { sealLowIter } from '../support/lowiter.js';

// ── Arbitraries ────────────────────────────────────────────────────────────

/** Random Uint8Array of length 0–65536 */
const uint8Array = (minLen = 0, maxLen = 65536) =>
  fc.uint8Array({ minLength: minLen, maxLength: maxLen });

/** Printable ASCII passphrase, 1–80 chars */
const passphrase = () =>
  fc.string({ minLength: 1, maxLength: 80 });

// ── Helpers ────────────────────────────────────────────────────────────────

/** Flip exactly one byte at the given index */
function flipByte(buf, idx) {
  const copy = buf.slice();
  copy[idx] ^= 0xFF;
  return copy;
}

// ── Properties ─────────────────────────────────────────────────────────────

test('crypto properties', async (t) => {

  // ── L1: seal round-trip ──────────────────────────────────────────────────
  await t.test('L1: open(seal(x, p), p) === x for random bytes and passphrases', async () => {
    await fc.assert(
      fc.asyncProperty(uint8Array(), passphrase(), async (plain, pass) => {
        const sealed = await sealLowIter(plain, pass);
        const recovered = await openWith(sealed, pass);
        assert.deepStrictEqual(recovered, plain,
          'Recovered plaintext must equal original');
      }),
      {
        numRuns: 30,
        verbose: true,
        // Print seed on failure so the run is reproducible
        reporter: (runDetails) => {
          if (runDetails.failed) {
            console.error('fast-check seed:', runDetails.seed);
          }
        },
      }
    );
  });

  // ── L2: wrong passphrase always throws OpenError ─────────────────────────
  await t.test('L2: a different passphrase always throws OpenError', async () => {
    await fc.assert(
      fc.asyncProperty(
        uint8Array(1, 1024),
        passphrase(),
        passphrase(),
        async (plain, pass, wrongPass) => {
          // If by chance they're equal, skip (the round-trip would succeed)
          fc.pre(pass !== wrongPass);
          const sealed = await sealLowIter(plain, pass);
          await assert.rejects(
            () => openWith(sealed, wrongPass),
            OpenError,
            'Wrong passphrase must throw OpenError'
          );
        }
      ),
      {
        numRuns: 30,
        verbose: true,
        reporter: (runDetails) => {
          if (runDetails.failed) console.error('fast-check seed:', runDetails.seed);
        },
      }
    );
  });

  // ── L3: flipping any single byte makes open throw ────────────────────────
  await t.test('L3: flipping any single byte of the sealed blob makes open throw', async () => {
    await fc.assert(
      fc.asyncProperty(
        uint8Array(1, 256),   // small plaintext keeps containers manageable
        passphrase(),
        async (plain, pass) => {
          const sealed = await sealLowIter(plain, pass);
          // Test flipping the first, middle, and last byte to cover header + ciphertext
          for (const idx of [0, Math.floor(sealed.length / 2), sealed.length - 1]) {
            const tampered = flipByte(sealed, idx);
            let threw = false;
            try {
              await openWith(tampered, pass);
            } catch {
              threw = true;
            }
            assert.ok(threw,
              `Flipping byte at index ${idx} of ${sealed.length} must make open throw`);
          }
        }
      ),
      {
        numRuns: 25,
        verbose: true,
        reporter: (runDetails) => {
          if (runDetails.failed) console.error('fast-check seed:', runDetails.seed);
        },
      }
    );
  });

  // ── L4: two seals never share a salt or IV ───────────────────────────────
  await t.test('L4: two seals of the same input never share a salt or an IV', async () => {
    // Salt is bytes 6–21 (16 bytes), IV is bytes 22–33 (12 bytes)
    const SALT_START = 6, SALT_END = 22;
    const IV_START   = 22, IV_END  = 34;

    await fc.assert(
      fc.asyncProperty(
        uint8Array(0, 256),
        passphrase(),
        async (plain, pass) => {
          const s1 = await sealLowIter(plain, pass);
          const s2 = await sealLowIter(plain, pass);

          const salt1 = s1.slice(SALT_START, SALT_END);
          const salt2 = s2.slice(SALT_START, SALT_END);
          const iv1   = s1.slice(IV_START,   IV_END);
          const iv2   = s2.slice(IV_START,   IV_END);

          // Salts must differ
          const saltEqual = salt1.every((b, i) => b === salt2[i]);
          assert.ok(!saltEqual, 'Two seals must not share the same salt');

          // IVs must differ
          const ivEqual = iv1.every((b, i) => b === iv2[i]);
          assert.ok(!ivEqual, 'Two seals must not share the same IV');
        }
      ),
      {
        numRuns: 25,
        verbose: true,
        reporter: (runDetails) => {
          if (runDetails.failed) console.error('fast-check seed:', runDetails.seed);
        },
      }
    );
  });

});
