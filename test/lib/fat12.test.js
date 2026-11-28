import { test } from 'node:test';
import assert from 'node:assert';
import { format, writeFiles, readFiles, to83 } from '../../src/lib/fat12.js';

test('fat12', async (t) => {
  await t.test('format creates 1.44 MB disk', () => {
    const disk = format();

    assert.ok(disk instanceof Uint8Array, 'Should return Uint8Array');
    assert.strictEqual(disk.byteLength, 1_474_560, 'Should be exactly 1.44 MB');
  });

  await t.test('boot sector has correct magic signature', () => {
    const disk = format();

    // Boot signature at offset 510-511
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

    // Create more than 224 file entries
    for (let i = 0; i < 230; i++) {
      files.push({
        name: `FILE${i}.TXT`,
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
    // Create a file larger than available space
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
});
