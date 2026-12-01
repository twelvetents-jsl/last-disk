/**
 * test/lib/fat12.property.test.js — Property tests L6–L8 with fast-check
 *
 * L6  Any set of up to 10 files with valid 8.3 names whose total size fits on
 *     the disk reads back byte-identical through the independent chain-following
 *     reader (added with commit 8550b15 in fat12.test.js).
 *
 * L7  After writeFiles:
 *     (a) FAT copy 1 equals FAT copy 2.
 *     (b) Every file's FAT chain ends with an end-of-chain mark (≥ 0xFF8).
 *     (c) No cluster appears in two distinct chains (no cross-links).
 *     (d) No file's chain covers fewer clusters than its declared size requires.
 *
 * L8  to83 output is exactly 11 upper-case characters matching the 8.3
 *     pattern, and distinct valid 8.3 input names always produce distinct
 *     to83 outputs.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { format, writeFiles, to83, readFAT12 } from '../../src/lib/fat12.js';

// ── Constants (must match src/lib/fat12.js) ───────────────────────────────

const SECTOR_SIZE         = 512;
const FAT_OFFSET_SECTORS  = 1;
const FAT_SECTORS         = 9;
const ROOT_DIR_OFFSET_S   = FAT_OFFSET_SECTORS + 2 * FAT_SECTORS;   // 19
const ROOT_DIR_ENTRIES    = 224;
const DATA_AREA_OFFSET_S  = ROOT_DIR_OFFSET_S + 14;                  // 33
const DIR_ENTRY_SIZE      = 32;
const BYTES_PER_CLUSTER   = 512;
const TOTAL_DATA_CLUSTERS = 2847;
const DATA_AREA_BYTES     = TOTAL_DATA_CLUSTERS * BYTES_PER_CLUSTER; // 1,457,664
const ATTR_VOLUME_LABEL   = 0x08;

// ── Independent chain-following reader (duplicated from fat12.test.js) ────
//
// This reader does NOT use the directory entry's size field to decide how many
// bytes to return.  Instead it follows the FAT chain to collect clusters, then
// concatenates those sectors and trims to the directory-entry size.  It was
// introduced as a ground-truth checker with commit 8550b15.

function chainReader(disk) {
  const fat = disk.slice(
    FAT_OFFSET_SECTORS * SECTOR_SIZE,
    (FAT_OFFSET_SECTORS + FAT_SECTORS) * SECTOR_SIZE
  );

  const files = [];
  const rootBase = ROOT_DIR_OFFSET_S * SECTOR_SIZE;

  for (let i = 0; i < ROOT_DIR_ENTRIES; i++) {
    const off = rootBase + i * DIR_ENTRY_SIZE;
    if (disk[off] === 0) break;      // end of directory
    if (disk[off] === 0xE5) continue; // deleted

    const attrs = disk[off + 11];
    if (attrs & ATTR_VOLUME_LABEL) continue;
    if (attrs & 0x10) continue; // subdirectory

    const namePart = new TextDecoder().decode(disk.slice(off, off + 8)).trimEnd();
    const extPart  = new TextDecoder().decode(disk.slice(off + 8, off + 11)).trimEnd();
    const name = extPart ? `${namePart}.${extPart}` : namePart;

    const size = (disk[off + 28] | (disk[off + 29] << 8) |
                  (disk[off + 30] << 16) | (disk[off + 31] << 24)) >>> 0;
    const startCluster = disk[off + 26] | (disk[off + 27] << 8);

    // Follow FAT chain
    const clusterData = [];
    let cluster = startCluster;
    while (cluster >= 2 && cluster < 0xFF8) {
      const dataOff = DATA_AREA_OFFSET_S * SECTOR_SIZE + (cluster - 2) * SECTOR_SIZE;
      clusterData.push(disk.slice(dataOff, dataOff + SECTOR_SIZE));
      cluster = readFAT12(fat, cluster);
    }

    // Concatenate and trim to exact file size
    const raw = new Uint8Array(clusterData.length * SECTOR_SIZE);
    for (let j = 0; j < clusterData.length; j++) {
      raw.set(clusterData[j], j * SECTOR_SIZE);
    }
    files.push({ name, data: raw.slice(0, size), size });
  }
  return files;
}

// ── Helpers for inspecting raw FAT ───────────────────────────────────────

function getFat(disk, copyIndex) {
  const start = (FAT_OFFSET_SECTORS + copyIndex * FAT_SECTORS) * SECTOR_SIZE;
  return disk.slice(start, start + FAT_SECTORS * SECTOR_SIZE);
}

/**
 * Collect the full FAT chain for a file starting at startCluster.
 * Returns the list of clusters, or null if a cycle is detected.
 */
function collectChain(fat, startCluster, maxClusters) {
  const chain = [];
  const seen = new Set();
  let cluster = startCluster;
  while (cluster >= 2 && cluster < 0xFF8) {
    if (seen.has(cluster)) return null; // cycle
    seen.add(cluster);
    chain.push(cluster);
    if (chain.length > maxClusters) return null; // runaway
    cluster = readFAT12(fat, cluster);
  }
  return { chain, lastEntry: cluster };
}

// ── Arbitraries ───────────────────────────────────────────────────────────

/**
 * Valid 8.3 base name: 1–8 uppercase letters/digits.
 * We restrict to [A-Z0-9] to keep names unambiguous.
 */
const name83Base = fc.stringMatching(/^[A-Z0-9]{1,8}$/);

/**
 * Valid 8.3 extension: 0–3 uppercase letters/digits (empty = no extension).
 */
const name83Ext = fc.oneof(
  fc.constant(''),
  fc.stringMatching(/^[A-Z0-9]{1,3}$/)
);

/** A single valid 8.3 filename like "FILE.TXT" or "README" */
const filename83 = fc.tuple(name83Base, name83Ext).map(([base, ext]) =>
  ext ? `${base}.${ext}` : base
);

/**
 * A set of up to 10 unique 8.3 filenames.
 * uniqueArray guarantees the names are distinct so the directory is valid.
 */
const uniqueFilenames = fc.uniqueArray(filename83, {
  minLength: 1,
  maxLength: 10,
  selector: (x) => x,
});

/**
 * A file with a fixed 8.3 name and random data sized to fit on the disk.
 * We keep individual file data ≤ 128 KB to ensure a 10-file set fits.
 */
function makeFile(name) {
  return fc.uint8Array({ minLength: 0, maxLength: 131_072 }).map(data => ({ name, data }));
}

// ── L6: chain-reader round-trip ───────────────────────────────────────────

test('fat12 properties', async (t) => {

  await t.test('L6: writeFiles + chainReader round-trip is byte-identical', async () => {
    await fc.assert(
      fc.asyncProperty(
        uniqueFilenames.chain(names =>
          fc.tuple(...names.map(makeFile))
            .map(files => Array.from(files))
        ),
        async (filesArr) => {
          const files = Array.from(filesArr);

          // Check total fits (10 files × 128 KB ≤ 1,310,720 < DATA_AREA_BYTES)
          const totalBytes = files.reduce((s, f) => s + f.data.byteLength, 0);
          fc.pre(totalBytes <= DATA_AREA_BYTES - 2048); // leave a small margin

          const disk = writeFiles(format(), files);
          const result = chainReader(disk);

          assert.strictEqual(result.length, files.length,
            'chain reader must find the same number of files');

          for (let i = 0; i < files.length; i++) {
            assert.deepStrictEqual(result[i].data, files[i].data,
              `File "${files[i].name}" data must be byte-identical through chain reader`);
          }
        }
      ),
      {
        numRuns: 40,
        verbose: true,
        reporter: (d) => { if (d.failed) console.error('fast-check seed:', d.seed); },
      }
    );
  });

  // ── L7: FAT invariants ────────────────────────────────────────────────────

  await t.test('L7a: FAT copy 1 equals FAT copy 2 after writeFiles', async () => {
    await fc.assert(
      fc.asyncProperty(
        uniqueFilenames.chain(names =>
          fc.tuple(...names.map(makeFile))
        ),
        (filesArr) => {
          const files = Array.from(filesArr);
          const totalBytes = files.reduce((s, f) => s + f.data.byteLength, 0);
          fc.pre(totalBytes <= DATA_AREA_BYTES - 2048);

          const disk = writeFiles(format(), files);
          const fat1 = getFat(disk, 0);
          const fat2 = getFat(disk, 1);

          assert.deepStrictEqual(fat1, fat2, 'FAT copy 1 must equal FAT copy 2');
        }
      ),
      {
        numRuns: 40,
        verbose: true,
        reporter: (d) => { if (d.failed) console.error('fast-check seed:', d.seed); },
      }
    );
  });

  await t.test('L7b: every file chain ends with an end-of-chain mark', async () => {
    await fc.assert(
      fc.asyncProperty(
        // Only non-empty files so chains exist to check
        fc.uniqueArray(filename83, { minLength: 1, maxLength: 5, selector: x => x })
          .chain(names =>
            fc.tuple(...names.map(n =>
              fc.uint8Array({ minLength: 1, maxLength: 65_536 }).map(data => ({ name: n, data }))
            ))
          ),
        (filesArr) => {
          const files = Array.from(filesArr);
          const totalBytes = files.reduce((s, f) => s + f.data.byteLength, 0);
          fc.pre(totalBytes <= DATA_AREA_BYTES - 2048);

          const disk = writeFiles(format(), files);
          const fat = getFat(disk, 0);

          // Parse directory to get start clusters
          const rootBase = ROOT_DIR_OFFSET_S * SECTOR_SIZE;
          let fileCount = 0;
          for (let i = 0; i < ROOT_DIR_ENTRIES; i++) {
            const off = rootBase + i * DIR_ENTRY_SIZE;
            if (disk[off] === 0) break;
            const attrs = disk[off + 11];
            if (attrs & ATTR_VOLUME_LABEL) continue;
            if (attrs & 0x10) continue;

            const size = (disk[off + 28] | (disk[off + 29] << 8) |
                          (disk[off + 30] << 16) | (disk[off + 31] << 24)) >>> 0;
            const start = disk[off + 26] | (disk[off + 27] << 8);

            if (size === 0 || start < 2) continue;

            const result = collectChain(fat, start, TOTAL_DATA_CLUSTERS);
            assert.ok(result !== null, `File ${i}: FAT chain must not cycle`);
            assert.ok(result.lastEntry >= 0xFF8,
              `File ${i} start=${start}: chain must end with EOC (got 0x${result.lastEntry.toString(16)})`);
            fileCount++;
          }
          assert.ok(fileCount === files.length,
            `Expected ${files.length} file chains, found ${fileCount}`);
        }
      ),
      {
        numRuns: 40,
        verbose: true,
        reporter: (d) => { if (d.failed) console.error('fast-check seed:', d.seed); },
      }
    );
  });

  await t.test('L7c: no cluster appears in two distinct file chains', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(filename83, { minLength: 2, maxLength: 5, selector: x => x })
          .chain(names =>
            fc.tuple(...names.map(n =>
              fc.uint8Array({ minLength: 1, maxLength: 32_768 }).map(data => ({ name: n, data }))
            ))
          ),
        (filesArr) => {
          const files = Array.from(filesArr);
          const totalBytes = files.reduce((s, f) => s + f.data.byteLength, 0);
          fc.pre(totalBytes <= DATA_AREA_BYTES - 2048);

          const disk = writeFiles(format(), files);
          const fat = getFat(disk, 0);

          // Collect all chains from the directory
          const allClusters = new Map(); // cluster → fileIndex
          const rootBase = ROOT_DIR_OFFSET_S * SECTOR_SIZE;
          let fileIdx = 0;

          for (let i = 0; i < ROOT_DIR_ENTRIES; i++) {
            const off = rootBase + i * DIR_ENTRY_SIZE;
            if (disk[off] === 0) break;
            const attrs = disk[off + 11];
            if (attrs & ATTR_VOLUME_LABEL) continue;
            if (attrs & 0x10) continue;

            const size = (disk[off + 28] | (disk[off + 29] << 8) |
                          (disk[off + 30] << 16) | (disk[off + 31] << 24)) >>> 0;
            const start = disk[off + 26] | (disk[off + 27] << 8);

            if (size === 0 || start < 2) { fileIdx++; continue; }

            const result = collectChain(fat, start, TOTAL_DATA_CLUSTERS);
            assert.ok(result !== null, `File ${fileIdx}: chain must not cycle`);

            for (const cluster of result.chain) {
              const prev = allClusters.get(cluster);
              assert.ok(prev === undefined,
                `Cluster ${cluster} appears in both file ${prev} and file ${fileIdx} (cross-link)`);
              allClusters.set(cluster, fileIdx);
            }
            fileIdx++;
          }
        }
      ),
      {
        numRuns: 40,
        verbose: true,
        reporter: (d) => { if (d.failed) console.error('fast-check seed:', d.seed); },
      }
    );
  });

  await t.test('L7d: no file chain is shorter than its declared size requires', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(filename83, { minLength: 1, maxLength: 5, selector: x => x })
          .chain(names =>
            fc.tuple(...names.map(n =>
              fc.uint8Array({ minLength: 1, maxLength: 65_536 }).map(data => ({ name: n, data }))
            ))
          ),
        (filesArr) => {
          const files = Array.from(filesArr);
          const totalBytes = files.reduce((s, f) => s + f.data.byteLength, 0);
          fc.pre(totalBytes <= DATA_AREA_BYTES - 2048);

          const disk = writeFiles(format(), files);
          const fat = getFat(disk, 0);

          const rootBase = ROOT_DIR_OFFSET_S * SECTOR_SIZE;
          for (let i = 0; i < ROOT_DIR_ENTRIES; i++) {
            const off = rootBase + i * DIR_ENTRY_SIZE;
            if (disk[off] === 0) break;
            const attrs = disk[off + 11];
            if (attrs & ATTR_VOLUME_LABEL) continue;
            if (attrs & 0x10) continue;

            const size = (disk[off + 28] | (disk[off + 29] << 8) |
                          (disk[off + 30] << 16) | (disk[off + 31] << 24)) >>> 0;
            const start = disk[off + 26] | (disk[off + 27] << 8);

            if (size === 0 || start < 2) continue;

            const minClusters = Math.ceil(size / BYTES_PER_CLUSTER);
            const result = collectChain(fat, start, TOTAL_DATA_CLUSTERS);
            assert.ok(result !== null, `File dir-entry ${i}: chain must not cycle`);
            assert.ok(result.chain.length >= minClusters,
              `Dir-entry ${i} (size=${size}): chain has ${result.chain.length} clusters, ` +
              `needs at least ${minClusters}`);
          }
        }
      ),
      {
        numRuns: 40,
        verbose: true,
        reporter: (d) => { if (d.failed) console.error('fast-check seed:', d.seed); },
      }
    );
  });

  // ── L8: to83 format and injectivity ──────────────────────────────────────

  await t.test('L8a: to83 always returns exactly 11 upper-case characters', async () => {
    await fc.assert(
      fc.property(
        // Any string input — to83 must always return a valid 11-char result
        fc.string({ minLength: 0, maxLength: 40 }),
        (name) => {
          const result = to83(name);

          assert.strictEqual(typeof result, 'string', 'to83 must return a string');
          assert.strictEqual(result.length, 11, `to83("${name}") must be 11 chars, got ${result.length}`);

          // All chars must be uppercase or space (spaces used for padding)
          assert.ok(
            /^[A-Z0-9 !#$%&'()\-@^_`{}~]{11}$/.test(result) ||
            // Some filenames may contain only uppercase letters/digits/spaces after truncation
            /^[A-Z0-9 ]{11}$/.test(result),
            `to83("${name}") = "${result}" must be 11 upper-case/space chars`
          );
        }
      ),
      {
        numRuns: 200,
        verbose: true,
        reporter: (d) => { if (d.failed) console.error('fast-check seed:', d.seed); },
      }
    );
  });

  await t.test('L8b: distinct valid 8.3 filenames produce distinct to83 outputs', async () => {
    await fc.assert(
      fc.property(
        fc.uniqueArray(filename83, { minLength: 2, maxLength: 20, selector: x => x }),
        (names) => {
          const outputs = names.map(to83);
          const unique = new Set(outputs);

          assert.strictEqual(unique.size, names.length,
            `to83 must map distinct valid 8.3 names to distinct outputs.\n` +
            `Names: ${JSON.stringify(names)}\n` +
            `Outputs: ${JSON.stringify(outputs)}`);
        }
      ),
      {
        numRuns: 200,
        verbose: true,
        reporter: (d) => { if (d.failed) console.error('fast-check seed:', d.seed); },
      }
    );
  });

});
