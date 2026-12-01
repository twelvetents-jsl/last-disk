#!/usr/bin/env node

/**
 * scripts/build-demo-image.mjs — Build a demo FAT12 image for CI verification
 *
 * Generates a sample LAST DISK image (LASTDISK.IMG) with synthetic demo documents.
 * The image is exactly 1,474,560 bytes and can be verified with fsck.fat and mtools.
 *
 * Usage: node scripts/build-demo-image.mjs [output-path]
 */

import { format, writeFiles } from '../src/lib/fat12.js';
import { VIEWER_TEMPLATE } from '../src/generated/viewer-template.js';
import { seal } from '../src/lib/crypto.js';
import { pack } from '../src/lib/container.js';
import { buildDemoItems } from './gen-demo.mjs';
import { writeFileSync } from 'fs';
import { resolve } from 'path';

const DEMO_PASSPHRASE = 'demo';

async function buildDemoImage(outputPath) {
  // Generate demo items
  const items = await buildDemoItems();
  
  // Convert to format needed by pack()
  const files = items.map(it => ({
    name: it.name,
    type: it.type || 'binary',
    mimeType: it.type,
    data: it.data instanceof Uint8Array ? it.data : new TextEncoder().encode(it.data),
  }));

  // Pack and seal
  const archive = await pack(files);
  const container = await seal(archive, DEMO_PASSPHRASE);

  // Create base64 container for viewer
  let base64Container = '';
  const CH = 0x8000;
  for (let i = 0; i < container.length; i += CH) {
    base64Container += btoa(String.fromCharCode(...container.subarray(i, i + CH)));
  }

  // Create label
  const label = {
    familyName: 'Sample Family',
    sealedDate: new Date().toISOString().split('T')[0],
    sealed: true,
    items: files.length,
  };

  // Create the HTM viewer with embedded container
  const labelJson = JSON.stringify(label);
  const htm = VIEWER_TEMPLATE
    .replace(
      /<script type="application\/json" id="label">.*?<\/script>/s,
      `<script type="application/json" id="label">${labelJson}</script>`
    )
    .replace(
      /<script type="application\/octet-stream" id="ldsk">.*?<\/script>/s,
      `<script type="application/octet-stream" id="ldsk">${base64Container}</script>`
    );

  // Create README.TXT
  const readme = `LAST DISK — Sample Family
Sealed: ${label.sealedDate}

This is a demonstration disk with ${files.length} sample documents.
Passphrase: demo

For more information, see: https://github.com/[repo]/LAST DISK
`;

  // Format a 1.44 MB FAT12 disk
  const diskImage = format();

  // Write files to disk
  const success = writeFiles(diskImage, [
    { name: 'LASTDISK.HTM', data: new TextEncoder().encode(htm) },
    { name: 'README.TXT', data: new TextEncoder().encode(readme) },
  ]);

  if (!success) {
    throw new Error('Failed to write files to FAT12 image');
  }

  // Write to output file
  writeFileSync(outputPath, diskImage);
  console.log(`Demo image written to ${outputPath} (${diskImage.length} bytes)`);

  return diskImage;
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
