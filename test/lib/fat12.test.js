import { test } from 'node:test';
import assert from 'node:assert';
import { format, writeFiles, readFiles, to83, readFAT12 } from '../../src/lib/fat12.js';

// ── Independent chain-following reader used as a ground-truth check ───────
//
// This reader does NOT use the directory entry's size field to decide how many
// bytes to return.  Instead it follows the FAT chain to collect clusters, then
// concatenates those sectors and trims to the directory-entry size.  This
// catches bugs where our writer populates the data area but leaves the chain
// unwritten (or vice-versa).

const SECTOR_SIZE = 512;
const TOTAL_SECTORS = 2_880;
const FAT_OFFSET_SECTORS = 1;
const FAT_SECTORS = 9;
const ROOT_DIR_OFFSET_SECTORS = FAT_OFFSET_SECTORS + 2 * FAT_SECTORS;
const ROOT_DIR_ENTRIES = 224;
const DATA_AREA_OFFSET_SECTORS = ROOT_DIR_OFFSET_SECTORS + 14;
const DIR_ENTRY_SIZE = 32;
const ATTR_VOLUME_LABEL = 0x08;

function chainReader(disk) {
  const fat = disk.slice(
    FAT_OFFSET_SECTORS * SECTOR_SIZE,
    (FAT_OFFSET_SECTORS + FAT_SECTORS) * SECTOR_SIZE
  );

  const files = [];
  const rootBase = ROOT_DIR_OFFSET_SECTORS * SECTOR_SIZE;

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
      const dataOff = DATA_AREA_OFFSET_SECTORS * SECTOR_SIZE + (cluster - 2) * SECTOR_SIZE;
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

// ── Tests ─────────────────────────────────────────────────────────────────

test('fat12', async (t) => {
  await t.test('format creates 1.44 MB disk', () => {
    const disk = format();
    assert.ok(disk instanceof Uint8Array, 'Should return Uint8Array');
    assert.strictEqual(disk.byteLength, 1_474_560, 'Should be exactly 1.44 MB');
  });

  await t.test('boot sector has correct magic signature', () => {
    const disk = format();
    assert.strictEqual(disk[510], 0x55, 'Boot signature byte 0');
    assert.strictEqual(disk[511], 0xAA, 'Boot signature byte 1');
  });

  await t.test('boot sector has correct BPB fields', () => {
    const disk = format();

    // Bytes per sector (512) at offset 11-12
    assert.strictEqual(disk[11], 0x00, 'Bytes per sector low byte');
    assert.strictEqual(disk[12], 0x02, 'Bytes per sector high byte');

    // Sectors per cluster (1) at offset 13
    assert.strictEqual(disk[13], 1, 'Sectors per cluster');

    // Reserved sectors (1) at offset 14-15
    assert.strictEqual(disk[14], 0x01, 'Reserved sectors low byte');
    assert.strictEqual(disk[15], 0x00, 'Reserved sectors high byte');

    // Number of FATs (2) at offset 16
    assert.strictEqual(disk[16], 2, 'Number of FATs');

    // Root directory entries (224) at offset 17-18
    assert.strictEqual(disk[17], 0xE0, 'Root directory entries low byte');
    assert.strictEqual(disk[18], 0x00, 'Root directory entries high byte');

    // Total sectors (2880 = 0x0B40) at offset 19-20
    assert.strictEqual(disk[19], 0x40, 'Total sectors low byte');
    assert.strictEqual(disk[20], 0x0B, 'Total sectors high byte');

    // Media descriptor (0xF0) at offset 21
    assert.strictEqual(disk[21], 0xF0, 'Media descriptor');

    // Sectors per FAT (9) at offset 22-23
    assert.strictEqual(disk[22], 0x09, 'Sectors per FAT low byte');
    assert.strictEqual(disk[23], 0x00, 'Sectors per FAT high byte');
  });

  await t.test('write and read single file', () => {
    const disk = format();
    const fileData = new TextEncoder().encode('Hello, World!');
    const files = [{ name: 'TEST.TXT', data: fileData }];

    const diskWithFile = writeFiles(disk, files);
    const readBack = readFiles(diskWithFile);

    assert.strictEqual(readBack.length, 1, 'Should read 1 file');
    assert.strictEqual(readBack[0].name, 'TEST.TXT');
    assert.deepStrictEqual(readBack[0].data, fileData);
  });

  await t.test('write and read multiple files', () => {
    const disk = format();
    const file1 = new TextEncoder().encode('First file');
    const file2 = new TextEncoder().encode('Second file content');

    const files = [
      { name: 'FILE1.TXT', data: file1 },
      { name: 'FILE2.TXT', data: file2 },
    ];

    const diskWithFiles = writeFiles(disk, files);
    const readBack = readFiles(diskWithFiles);

    assert.strictEqual(readBack.length, 2, 'Should read 2 files');
    assert.strictEqual(readBack[0].name, 'FILE1.TXT');
    assert.deepStrictEqual(readBack[0].data, file1);
    assert.strictEqual(readBack[1].name, 'FILE2.TXT');
    assert.deepStrictEqual(readBack[1].data, file2);
  });

  await t.test('to83 converts filename to 8.3 format', () => {
    assert.strictEqual(to83('test.txt'), 'TEST    TXT');
    assert.strictEqual(to83('longfilename.html'), 'LONGFILEHTM');
    assert.strictEqual(to83('a.b'), 'A       B  ');
    assert.strictEqual(to83('README'), 'README     ');
  });

  await t.test('write large file', () => {
    const disk = format();
    const largeData = new Uint8Array(50_000);
    for (let i = 0; i < largeData.length; i++) {
      largeData[i] = i % 256;
    }

    const files = [{ name: 'LARGE.BIN', data: largeData }];
    const diskWithFile = writeFiles(disk, files);
    const readBack = readFiles(diskWithFile);

    assert.deepStrictEqual(readBack[0].data, largeData);
  });

  await t.test('write empty file', () => {
    const disk = format();
    const files = [
      { name: 'EMPTY.TXT', data: new Uint8Array(0) },
      { name: 'NOTEMPTY.TXT', data: new TextEncoder().encode('x') },
    ];

    const diskWithFiles = writeFiles(disk, files);
    const readBack = readFiles(diskWithFiles);

    assert.strictEqual(readBack.length, 2);
    assert.strictEqual(readBack[0].size, 0);
    assert.strictEqual(readBack[0].data.byteLength, 0);
  });

  await t.test('binary data round-trip', () => {
    const disk = format();
    const binaryData = new Uint8Array([
      0x00, 0x01, 0x02, 0x03, 0xFC, 0xFD, 0xFE, 0xFF,
      0x50, 0x4B, 0x03, 0x04, // ZIP file magic
    ]);

    const files = [{ name: 'BINARY.BIN', data: binaryData }];
    const diskWithFile = writeFiles(disk, files);
    const readBack = readFiles(diskWithFile);

    assert.deepStrictEqual(readBack[0].data, binaryData);
  });

  await t.test('writeFiles rejects invalid disk', () => {
    const invalidDisk = new Uint8Array(1_000);

    assert.throws(
      () => writeFiles(invalidDisk, []),
      /Invalid disk size/,
      'Should reject invalid disk'
    );
  });

  await t.test('readFiles rejects invalid disk', () => {
    const invalidDisk = new Uint8Array(1_000);

    assert.throws(
      () => readFiles(invalidDisk),
      /Invalid disk size/,
      'Should reject invalid disk'
    );
  });

  await t.test('writeFiles rejects too many files', () => {
    const disk = format();
    const files = [];

    // Volume label takes entry 0, so 223 file entries fill up the rest.
    // Adding 224+ should fail.
    for (let i = 0; i < 230; i++) {
      files.push({
        name: `FILE${i < 100 ? String(i).padStart(2,'0') : i}.TX`,
        data: new TextEncoder().encode('x'),
      });
    }

    assert.throws(
      () => writeFiles(disk, files),
      /Too many files/,
      'Should reject too many files'
    );
  });

  await t.test('writeFiles rejects files that do not fit', () => {
    const disk = format();
    const hugeData = new Uint8Array(2_000_000);

    assert.throws(
      () => writeFiles(disk, [{ name: 'HUGE.BIN', data: hugeData }]),
      /File too large|not enough space/,
      'Should reject oversized file'
    );
  });

  await t.test('filename with extension round-trip', () => {
    const disk = format();
    const files = [
      { name: 'README.MD', data: new TextEncoder().encode('# Test') },
      { name: 'SCRIPT.SH', data: new TextEncoder().encode('#!/bin/bash') },
    ];

    const diskWithFiles = writeFiles(disk, files);
    const readBack = readFiles(diskWithFiles);

    assert.strictEqual(readBack[0].name, 'README.MD');
    assert.strictEqual(readBack[1].name, 'SCRIPT.SH');
  });

  await t.test('mixed file sizes', () => {
    const disk = format();
    const files = [
      { name: 'SMALL.TXT', data: new TextEncoder().encode('x') },
      { name: 'MEDIUM.TXT', data: new Uint8Array(1_024) },
      { name: 'LARGE.BIN', data: new Uint8Array(10_000) },
    ];

    const diskWithFiles = writeFiles(disk, files);
    const readBack = readFiles(diskWithFiles);

    assert.strictEqual(readBack.length, 3);
    assert.strictEqual(readBack[0].size, 1);
    assert.strictEqual(readBack[1].size, 1_024);
    assert.strictEqual(readBack[2].size, 10_000);
  });

  // ── FAT chain correctness ────────────────────────────────────────────────

  await t.test('both FAT copies are identical after writeFiles', () => {
    const disk = format();
    const files = [
      { name: 'FILE1.TXT', data: new Uint8Array(2_000) },
      { name: 'FILE2.TXT', data: new Uint8Array(3_000) },
    ];
    writeFiles(disk, files);

    const FAT_SIZE = 9 * 512;
    const fat1 = disk.slice(1 * 512, 1 * 512 + FAT_SIZE);
    const fat2 = disk.slice((1 + 9) * 512, (1 + 9) * 512 + FAT_SIZE);

    assert.deepStrictEqual(fat1, fat2, 'Both FAT copies must be identical');
  });

  await t.test('FAT chain ends with EOC for each file', () => {
    const disk = format();
    writeFiles(disk, [
      { name: 'MULTI.BIN', data: new Uint8Array(2_048) }, // 4 clusters
    ]);

    const fat = disk.slice(1 * 512, 1 * 512 + 9 * 512);
    // Start cluster is 2; 4 clusters → clusters 2,3,4,5; last should be EOC
    const c2 = readFAT12(fat, 2);
    const c3 = readFAT12(fat, 3);
    const c4 = readFAT12(fat, 4);
    const c5 = readFAT12(fat, 5);

    assert.strictEqual(c2, 3, 'Cluster 2 → 3');
    assert.strictEqual(c3, 4, 'Cluster 3 → 4');
    assert.strictEqual(c4, 5, 'Cluster 4 → 5');
    assert.ok(c5 >= 0xFF8, `Cluster 5 should be EOC, got 0x${c5.toString(16)}`);
  });

  await t.test('directory entries carry a valid DOS date (non-zero)', () => {
    const disk = format();
    const stamp = new Date(2026, 11, 1, 10, 30, 0); // 2026-12-01 10:30:00
    writeFiles(disk, [{ name: 'TEST.TXT', data: new Uint8Array(10) }], { date: stamp });

    // Root dir entry 1 (entry 0 is volume label)
    const dirOff = (ROOT_DIR_OFFSET_SECTORS * 512) + 1 * DIR_ENTRY_SIZE;
    const writeDate = disk[dirOff + 24] | (disk[dirOff + 25] << 8);
    const writeTime = disk[dirOff + 22] | (disk[dirOff + 23] << 8);

    assert.ok(writeDate !== 0, `Write date must be non-zero (got ${writeDate})`);
    assert.ok(writeTime !== 0, `Write time must be non-zero (got ${writeTime})`);
  });

  await t.test('volume-label entry is first in root directory', () => {
    const disk = format();
    writeFiles(disk, [{ name: 'TEST.TXT', data: new Uint8Array(10) }]);

    const dirOff = ROOT_DIR_OFFSET_SECTORS * 512;
    const attrs = disk[dirOff + 11];

    assert.strictEqual(attrs & ATTR_VOLUME_LABEL, ATTR_VOLUME_LABEL,
      'First root-dir entry must be the volume label');
  });

  await t.test('chain-following reader returns files byte-identical to writeFiles input', () => {
    const disk = format();
    // 234,961 bytes → 459 clusters (matches the bug report size)
    const htm = new Uint8Array(234_961);
    for (let i = 0; i < htm.length; i++) htm[i] = (i * 7 + 13) & 0xFF;
    const readme = new TextEncoder().encode('README content for the disk.\n');

    writeFiles(disk, [
      { name: 'LASTDISK.HTM', data: htm },
      { name: 'README.TXT', data: readme },
    ]);

    const result = chainReader(disk);

    assert.strictEqual(result.length, 2, 'chain reader should find 2 files');
    assert.strictEqual(result[0].name, 'LASTDISK.HTM');
    assert.strictEqual(result[1].name, 'README.TXT');
    assert.deepStrictEqual(result[0].data, htm,
      'LASTDISK.HTM data must be byte-identical through chain reader');
    assert.deepStrictEqual(result[1].data, readme,
      'README.TXT data must be byte-identical through chain reader');
  });
});
