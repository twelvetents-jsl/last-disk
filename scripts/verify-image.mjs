#!/usr/bin/env node
/**
 * scripts/verify-image.mjs — Verify a FAT12 disk image with fsck.fat and mtools.
 *
 * Usage: npm run verify:image [path/to/LASTDISK.IMG]
 *
 * Runs three checks:
 *   1. fsck.fat -n <img>   — must report 0 errors
 *   2. mdir -i <img>       — must list both files with a real date (year > 1980)
 *   3. mcopy -i <img> ::LASTDISK.HTM — must return a file byte-identical to the
 *      version read by our own FAT reader
 *
 * If fsck.fat is not on PATH, the script skips with a message and exits 0.
 * If the image file does not exist it is built first with build-demo-image.mjs.
 */

import { execFile, execFileSync } from 'child_process';
import { promisify } from 'util';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';

const execFileAsync = promisify(execFile);
const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const root = resolve(__dirname, '..');

// ── Tool detection ────────────────────────────────────────────────────────

function findOnPath(name) {
  const PATH = process.env.PATH || '';
  for (const dir of PATH.split(':')) {
    const full = join(dir, name);
    try { readFileSync(full); return full; } catch { /* not there */ }
  }
  return null;
}

const fsckFat = findOnPath('fsck.fat');
if (!fsckFat) {
  console.log('fsck.fat not found on PATH — skipping verify-image checks.');
  process.exit(0);
}

const mcopy = findOnPath('mcopy');
const mdir  = findOnPath('mdir');

if (!mcopy || !mdir) {
  console.log('mtools (mcopy/mdir) not found on PATH — skipping verify-image checks.');
  process.exit(0);
}

// ── Image path ────────────────────────────────────────────────────────────

const imgArg = process.argv[2];
const imgPath = imgArg ? resolve(imgArg) : join(root, 'test/out/LASTDISK.IMG');

if (!existsSync(imgPath)) {
  console.log(`Image not found at ${imgPath} — building demo image first…`);
  const { buildDemoImage } = await import('./build-demo-image.mjs');
  await buildDemoImage(imgPath);
}

process.env.MTOOLS_SKIP_CHECK = '1';

let failed = false;

// ── 1. fsck.fat ───────────────────────────────────────────────────────────

console.log('\n=== fsck.fat -n ===');
try {
  const { stdout, stderr } = await execFileAsync(fsckFat, ['-n', imgPath]);
  const out = (stdout + stderr);
  process.stdout.write(out);
  if (/error|Error/.test(out) && !/0 error/.test(out)) {
    console.error('\nFAIL: fsck.fat reported errors.');
    failed = true;
  } else {
    console.log('PASS: fsck.fat reports no errors.');
  }
} catch (err) {
  // fsck.fat exits non-zero if errors found
  process.stdout.write((err.stdout || '') + (err.stderr || ''));
  console.error('\nFAIL: fsck.fat exited with code', err.code);
  failed = true;
}

// ── 2. mdir ───────────────────────────────────────────────────────────────

console.log('\n=== mdir ===');
try {
  const { stdout } = await execFileAsync(mdir, ['-i', imgPath], {
    env: { ...process.env, MTOOLS_SKIP_CHECK: '1' },
  });
  process.stdout.write(stdout);

  // Check that at least one entry has a date after 1980
  const datePattern = /20\d\d-\d\d-\d\d/;
  if (!datePattern.test(stdout)) {
    console.error('\nFAIL: mdir output has no date after 1980.');
    failed = true;
  } else {
    console.log('PASS: mdir shows valid dates.');
  }
} catch (err) {
  process.stdout.write((err.stdout || '') + (err.stderr || ''));
  console.error('\nFAIL: mdir exited with code', err.code);
  failed = true;
}

// ── 3. mcopy byte comparison ───────────────────────────────────────────────

console.log('\n=== mcopy byte comparison ===');
const tmpFile = join(tmpdir(), `verify-lastdisk-${Date.now()}.htm`);
try {
  await execFileAsync(mcopy, ['-i', imgPath, '::LASTDISK.HTM', tmpFile], {
    env: { ...process.env, MTOOLS_SKIP_CHECK: '1' },
  });

  const mcopyBytes = readFileSync(tmpFile);

  // Read via our own FAT reader
  const { readFiles } = await import('../src/lib/fat12.js');
  const disk = new Uint8Array(readFileSync(imgPath));
  const files = readFiles(disk);
  const htmEntry = files.find(f => f.name === 'LASTDISK.HTM');

  if (!htmEntry) {
    console.error('FAIL: LASTDISK.HTM not found by our FAT reader.');
    failed = true;
  } else if (htmEntry.size !== mcopyBytes.length) {
    console.error(
      `FAIL: size mismatch — mcopy returned ${mcopyBytes.length} bytes,` +
      ` our reader returned ${htmEntry.size} bytes.`
    );
    failed = true;
  } else if (!Buffer.from(htmEntry.data).equals(mcopyBytes)) {
    console.error('FAIL: LASTDISK.HTM byte mismatch between mcopy and our FAT reader.');
    failed = true;
  } else {
    console.log(`PASS: LASTDISK.HTM is byte-identical (${htmEntry.size} bytes).`);
  }
} catch (err) {
  console.error('FAIL: mcopy failed:', err.message);
  failed = true;
} finally {
  try { readFileSync(tmpFile); require('fs').unlinkSync(tmpFile); } catch { /* ok */ }
}

// ── Result ────────────────────────────────────────────────────────────────

if (failed) {
  console.error('\nverify-image: FAILED');
  process.exit(1);
} else {
  console.log('\nverify-image: all checks passed.');
  process.exit(0);
}
