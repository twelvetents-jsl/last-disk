/**
 * test/lib/container.property.test.js — Property tests L5 with fast-check
 *
 * L5a unpack(pack(items)) deep-equals items for any set of up to 20 files
 *     with random names, types and binary data.
 * L5b Flipping any single byte of a packed file's data region (past the
 *     manifest) causes unpack to throw a SHA-256 mismatch error.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { pack, unpack } from '../../src/lib/container.js';

// ── Arbitraries ────────────────────────────────────────────────────────────

/** Printable ASCII string, 1–32 chars */
const asciiString = (min = 1, max = 32) =>
  fc.string({ minLength: min, maxLength: max });

/** Random Uint8Array of length 0–4096 */
const fileData = () =>
  fc.uint8Array({ minLength: 0, maxLength: 4096 });

/** A single file object matching the pack() input shape */
const fileArb = () =>
  fc.record({
    name: asciiString(1, 24),
    type: asciiString(1, 12),
    data: fileData(),
  });

/** An array of 1–20 file objects */
const filesArb = () => fc.array(fileArb(), { minLength: 1, maxLength: 20 });

// ── L5a: pack/unpack round-trip ────────────────────────────────────────────

test('container properties', async (t) => {

  await t.test('L5a: unpack(pack(files)) deep-equals the original files', async () => {
    await fc.assert(
      fc.asyncProperty(filesArb(), async (files) => {
        const archive = await pack(files);
        const { files: recovered } = await unpack(archive);

        assert.strictEqual(recovered.length, files.length,
          'Recovered file count must match original');

        for (let i = 0; i < files.length; i++) {
          const orig = files[i];
          const got  = recovered[i];

          assert.strictEqual(got.name, orig.name, `File ${i} name must match`);
          assert.strictEqual(got.type, orig.type || 'binary', `File ${i} type must match`);

          // Normalise orig.data to Uint8Array (pack() accepts strings too)
          const origBytes = orig.data instanceof Uint8Array
            ? orig.data
            : new TextEncoder().encode(orig.data);

          assert.deepStrictEqual(got.data, origBytes,
            `File ${i} data must be byte-identical`);
        }
      }),
      {
        numRuns: 50,
        verbose: true,
        reporter: (d) => { if (d.failed) console.error('fast-check seed:', d.seed); },
      }
    );
  });

  // ── L5b: corrupting a file byte triggers SHA-256 rejection ───────────────

  await t.test('L5b: a single flipped byte in any file region causes a SHA-256 mismatch', async () => {
    await fc.assert(
      fc.asyncProperty(
        // At least one non-empty file so there is a byte to flip
        fc.array(
          fc.record({
            name: asciiString(1, 24),
            type: asciiString(1, 12),
            // Ensure each file has ≥1 byte so we can flip something
            data: fc.uint8Array({ minLength: 1, maxLength: 512 }),
          }),
          { minLength: 1, maxLength: 10 }
        ),
        fc.integer({ min: 0, max: 9 }),   // which file to target (clamped below)
        async (files, fileIdx) => {
          const targetIdx = fileIdx % files.length;

          const archive = await pack(files);

          // Locate the data region of the target file.
          // Archive layout: 4-byte manifest-length | manifest JSON | file bytes concat.
          const manifestLen =
            (archive[0] << 24) | (archive[1] << 16) | (archive[2] << 8) | archive[3];
          const dataStart = 4 + manifestLen;

          // Parse manifest to find the target file's byte offset within the data region
          const manifestJson = new TextDecoder().decode(archive.slice(4, dataStart));
          const manifest = JSON.parse(manifestJson);
          const entry = manifest[targetIdx];

          // Pick the first byte of that file's data
          const bytePos = dataStart + entry.offset;

          // Flip that byte
          const corrupted = archive.slice();
          corrupted[bytePos] ^= 0xFF;

          await assert.rejects(
            () => unpack(corrupted),
            /SHA-256 mismatch/,
            `Flipping byte at offset ${bytePos} (file ${targetIdx}) must cause SHA-256 mismatch`
          );
        }
      ),
      {
        numRuns: 50,
        verbose: true,
        reporter: (d) => { if (d.failed) console.error('fast-check seed:', d.seed); },
      }
    );
  });

});
