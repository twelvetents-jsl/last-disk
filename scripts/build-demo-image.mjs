#!/usr/bin/env node

/**
 * scripts/build-demo-image.mjs — Build a demo FAT12 image for CI verification
 *
 * Builds the sample disk through the same exportDisk() the app's Export screen
 * uses: pack, seal (AES-GCM, PBKDF2 600,000), LASTDISK.HTM with the container,
 * README.TXT, and a 1,474,560-byte FAT12 image holding both. It also writes the
 * HTM and README next to the image so CI can compare them with what mtools
 * copies back off the image (cmp).
 *
 * Usage: node scripts/build-demo-image.mjs [output-path]
 */

import { exportDisk } from '../src/ui/export.js';
import { buildDemoItems } from './gen-demo.mjs';
import { writeFileSync } from 'fs';
import { resolve, dirname, join } from 'path';

// Demo-only passphrase, shown on the demo screen. Never use a short passphrase for a real disk.
const DEMO_PASSPHRASE = 'demo';

async function buildDemoImage(outputPath) {
  const items = await buildDemoItems();
  const { htm, img, readme } = await exportDisk({
    items,
    familyName: 'Sample Family',
    passphrase: DEMO_PASSPHRASE,
    labelMeta: {},
  });
  if (img.length !== 1474560) {
    throw new Error(`Image is ${img.length} bytes, expected 1474560`);
  }
  writeFileSync(outputPath, img);
  writeFileSync(join(dirname(outputPath), 'LASTDISK.HTM'), htm);
  writeFileSync(join(dirname(outputPath), 'README.TXT'), readme);
  console.log(`Demo image written to ${outputPath} (${img.length} bytes; LASTDISK.HTM ${htm.length} bytes, ${items.length} items)`);
  return img;
}

// If run as script
if (import.meta.url === `file://${process.argv[1]}`) {
  const outputPath = process.argv[2] || 'test/out/LASTDISK.IMG';

  // Ensure output directory exists
  const { mkdirSync, existsSync } = await import('fs');
  const dir = outputPath.substring(0, outputPath.lastIndexOf('/'));
  if (dir && !existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  buildDemoImage(resolve(outputPath))
    .then(() => process.exit(0))
    .catch(err => { console.error(err); process.exit(1); });
}

export { buildDemoImage };
