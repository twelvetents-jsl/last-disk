/**
 * test/support/lowiter.js - Test-only module for low-iteration crypto
 * 
 * This module is used ONLY by test files to speed up crypto operations.
 * It MUST NOT be imported by src/, viewer/, or index.html.
 * 
 * The scripts/check-test-only.mjs verifies this invariant.
 */

import { sealWith } from '../../src/lib/crypto.js';

/**
 * Seal plaintext with low iterations (1000) for fast testing
 * 
 * @param {Uint8Array} plaintext - Data to encrypt
 * @param {string} passphrase - User passphrase
 * @returns {Promise<Uint8Array>} LDSK v1 container with low iterations
 */
export async function sealLowIter(plaintext, passphrase) {
  return sealWith(plaintext, passphrase, { iterations: 1000 });
}
