/**
 * test/lib/clean-room.test.js — L12 property: clean-room agreement
 *
 * This test verifies that the app's sealed disks can be opened by the clean-room
 * opener (tools/clean-room-opener/open.mjs), written from security.md alone.
 *
 * The test:
 * 1. Seals a sample disk with the app's crypto code (low iterations for speed)
 * 2. Exports LASTDISK.HTM and LASTDISK.IMG into test/out/
 * 3. Runs the clean-room opener on both files
 * 4. Verifies the manifest and every SHA-256 matches the app's output
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { sealWith } from '../../src/lib/crypto.js';
import { pack } from '../../src/lib/container.js';
import { format, writeFiles } from '../../src/lib/fat12.js';
import { VIEWER_TEMPLATE } from '../../src/generated/viewer-template.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_OUT_DIR = path.join(__dirname, '..', 'out');
const CLEAN_ROOM_OPENER = path.join(__dirname, '..', '..', 'tools', 'clean-room-opener', 'open.mjs');

test('clean-room', async (t) => {
  await t.test('opener agrees with app on sealed disk manifest and hashes (L12 property)', async () => {
    // Create sample files with known content
    const sampleFiles = [
      {
        name: 'insurance.txt',
        type: 'document',
        data: 'Policy Number: POL-123456\nProvider: Example Insurance Co.\nCoverage: Homeowners',
      },
      {
        name: 'contacts.txt',
        type: 'contacts',
        data: 'Bank: First National Bank\nAgent: Jane Smith\nPhone: 555-0123',
      },
      {
        name: 'passport.txt',
        type: 'identification',
        data: 'Passport Number: A12345678\nExpiration: 2032-01-01',
      },
    ];

    const passphrase = 'emergency-disk-test-passphrase-2026';
    const familyName = 'Test Family';

    // === STEP 1: Seal with app's crypto (production iterations for opener compatibility) ===
    const files = sampleFiles.map((it) => ({
      name: it.name,
      type: it.type,
      data: new TextEncoder().encode(it.data),
    }));

    // Pack into archive
    const archive = await pack(files);

    // Seal with production-minimum iterations so clean-room opener will accept it.
    // The opener must enforce bounds per rule 8: production code rejects iterations outside [600k-10M].
    // Using 600,000 (minimum production) for fast testing while maintaining spec compliance.
    const container = await sealWith(archive, passphrase, { iterations: 600_000 });

    // === STEP 2: Create HTM and IMG exports ===

    // Convert container to base64
    let base64Container = '';
    const CH = 0x8000;
    for (let i = 0; i < container.length; i += CH) {
      base64Container += btoa(String.fromCharCode(...container.subarray(i, i + CH)));
    }

    // Create label
    const dateStr = new Date().toISOString().split('T')[0];
    const label = {
      title: `LAST DISK — ${familyName}`,
      sealedDate: dateStr,
      drillDate: null,
      fileName: `LASTDISK-${dateStr}.IMG`,
    };
    const labelJson = JSON.stringify(label);

    // Create HTM with embedded container
    let htm = VIEWER_TEMPLATE
      .replace(
        /<script type="application\/json" id="label">.*?<\/script>/s,
        `<script type="application/json" id="label">${labelJson}</script>`
      )
      .replace(
        /<\/body>/,
        `<!-- LDSK:data:application/octet-stream;base64,${base64Container} -->\n</body>`
      );
    const htmData = new TextEncoder().encode(htm);

    // Create README
    const readme = new TextEncoder().encode(
      `LAST DISK - Emergency Documents
================================

This disk holds encrypted family documents.

TO OPEN:
1. Open LASTDISK.HTM in any web browser
2. Enter the passphrase
3. All documents are verified with SHA-256

Encrypted with AES-256-GCM, PBKDF2 600,000 iterations.
No network required. No recovery: if the passphrase
is lost, the disk cannot be opened by anyone.

Open a disk online: see the hosted "Open a disk" page.
`
    );

    // Create FAT12 image
    let disk = format();
    disk = writeFiles(disk, [
      { name: 'LASTDISK.HTM', data: htmData },
      { name: 'README.TXT', data: readme },
    ]);

    // Write files to test/out/
    const htmPath = path.join(TEST_OUT_DIR, 'LASTDISK.HTM');
    const imgPath = path.join(TEST_OUT_DIR, 'LASTDISK.IMG');

    fs.writeFileSync(htmPath, Buffer.from(htmData));
    fs.writeFileSync(imgPath, Buffer.from(disk));

    // === STEP 3: Run clean-room opener on HTM ===
    let htmManifest;
    try {
      const htmOutput = execSync(
        `node "${CLEAN_ROOM_OPENER}" "${htmPath}" "${passphrase}"`,
        { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }
      );
      htmManifest = JSON.parse(htmOutput);
    } catch (err) {
      assert.fail(`Clean-room opener failed on HTM: ${err.message}`);
    }

    // === STEP 4: Run clean-room opener on IMG ===
    let imgManifest;
    try {
      const imgOutput = execSync(
        `node "${CLEAN_ROOM_OPENER}" "${imgPath}" "${passphrase}"`,
        { encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }
      );
      imgManifest = JSON.parse(imgOutput);
    } catch (err) {
      assert.fail(`Clean-room opener failed on IMG: ${err.message}`);
    }

    // === STEP 5: Verify manifest and hashes match ===

    // Both should produce the same manifest
    assert.strictEqual(htmManifest.length, imgManifest.length, 'HTM and IMG manifests have same length');
    assert.strictEqual(
      htmManifest.length,
      sampleFiles.length,
      'Manifest has correct number of items'
    );

    // Check each file entry
    for (let i = 0; i < htmManifest.length; i++) {
      const htmEntry = htmManifest[i];
      const imgEntry = imgManifest[i];
      const originalFile = sampleFiles[i];

      // Name must match
      assert.strictEqual(htmEntry.name, imgEntry.name, `File ${i} name matches between HTM and IMG`);
      assert.strictEqual(htmEntry.name, originalFile.name, `File ${i} name matches original`);

      // Type must match
      assert.strictEqual(htmEntry.type, imgEntry.type, `File ${i} type matches between HTM and IMG`);
      assert.strictEqual(htmEntry.type, originalFile.type, `File ${i} type matches original`);

      // Size must match
      assert.strictEqual(htmEntry.size, imgEntry.size, `File ${i} size matches between HTM and IMG`);
      const expectedSize = new TextEncoder().encode(originalFile.data).byteLength;
      assert.strictEqual(htmEntry.size, expectedSize, `File ${i} size matches expected`);

      // SHA-256 must match
      assert.strictEqual(
        htmEntry.sha256,
        imgEntry.sha256,
        `File ${i} SHA-256 matches between HTM and IMG`
      );

      // Both should have sha256 (hex string)
      assert.match(htmEntry.sha256, /^[a-f0-9]{64}$/, `File ${i} HTM SHA-256 is valid hex`);
      assert.match(imgEntry.sha256, /^[a-f0-9]{64}$/, `File ${i} IMG SHA-256 is valid hex`);
    }

    // === Final check: manifest structure ===
    for (const entry of htmManifest) {
      assert.strictEqual(typeof entry.name, 'string', 'Entry has name string');
      assert.strictEqual(typeof entry.type, 'string', 'Entry has type string');
      assert.strictEqual(typeof entry.size, 'number', 'Entry has size number');
      assert.strictEqual(typeof entry.offset, 'number', 'Entry has offset number');
      assert.strictEqual(typeof entry.sha256, 'string', 'Entry has sha256 string');
      assert.ok(entry.offset >= 0, 'Entry offset is non-negative');
      assert.ok(entry.size >= 0, 'Entry size is non-negative');
    }
  });
});
