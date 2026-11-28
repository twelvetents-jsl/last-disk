/**
 * src/ui/export.js - Export disk to LASTDISK.HTM, LASTDISK.IMG, and README.TXT
 * 
 * Creates a complete FAT12 1.44 MB floppy image with:
 * - LASTDISK.HTM: self-opening viewer + base64-encoded LDSK container
 * - LASTDISK.IMG: FAT12 image file (1,474,560 bytes exactly)
 * - README.TXT: plain text instructions
 * - Label: export date and family name
 */

import { seal } from '../lib/crypto.js';
import { pack } from '../lib/container.js';
import { format, writeFiles } from '../lib/fat12.js';
import { VIEWER_TEMPLATE } from '../generated/viewer-template.js';

/**
 * Export disk to files
 * 
 * @param {Object} params - {items, familyName, passphrase, viewerTemplate}
 * @returns {Promise<Object>} {htm, img, readme, label}
 */
export async function exportDisk(params) {
  const { items, familyName, passphrase, viewerTemplate } = params;

  // 1. Pack items into archive
  const archive = pack(items);

  // 2. Seal archive with passphrase
  const container = await seal(archive, passphrase);

  // 3. Encode container as base64
  const base64Container = btoa(String.fromCharCode(...container));

  // 4. Create LASTDISK.HTM with embedded viewer and container
  const htm = createHTM(base64Container, viewerTemplate || VIEWER_TEMPLATE);

  // 5. Create LASTDISK.IMG (FAT12)
  const img = createFAT12Image(htm);

  // 6. Create README.TXT
  const readme = createReadme();

  // 7. Create label metadata
  const label = createLabel(familyName);

  return { htm, img, readme, label };
}

/**
 * Create LASTDISK.HTM with embedded viewer and container
 * 
 * @param {string} base64Container - Base64-encoded LDSK container
 * @param {string} viewerTemplate - HTML template with embedded viewer.js
 * @returns {Uint8Array} HTM file content
 */
function createHTM(base64Container, viewerTemplate) {
  // Insert container into viewer HTML as a comment with base64
  const htm = viewerTemplate.replace(
    /<\/body>/,
    `<!-- LDSK:${base64Container} -->
</body>`
  );

  return new TextEncoder().encode(htm);
}

/**
 * Create LASTDISK.IMG (FAT12 1.44 MB floppy image)
 * 
 * @param {Uint8Array} htm - LASTDISK.HTM content
 * @returns {Uint8Array} 1,474,560-byte FAT12 image
 */
function createFAT12Image(htm) {
  // Format empty disk
  let disk = format();

  // Create README.TXT
  const readme = createReadme();

  // Write files to disk
  disk = writeFiles(disk, [
    { name: 'LASTDISK.HTM', data: htm },
    { name: 'README.TXT', data: readme },
  ]);

  return disk;
}

/**
 * Create README.TXT with instructions
 * 
 * @returns {Uint8Array} README content
 */
function createReadme() {
  const text = `LAST DISK - Emergency Documents
================================

This disk contains encrypted family documents.

TO OPEN:
1. Open LASTDISK.HTM in any web browser
2. Enter your passphrase
3. All documents are verified with SHA-256

ABOUT:
- Encrypted with AES-256-GCM
- Uses PBKDF2 with 600,000 iterations
- No network required, works offline
- One passphrase seals all documents

https://lastdisk.dev
`;

  return new TextEncoder().encode(text);
}

/**
 * Create label metadata (export date, family name)
 * 
 * @param {string} familyName - Family name for the label
 * @returns {Object} Label info
 */
function createLabel(familyName) {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0]; // YYYY-MM-DD

  return {
    title: `LAST DISK — ${familyName || 'Family'}`,
    sealedDate: dateStr,
    fileName: `LASTDISK-${dateStr}.IMG`,
  };
}

/**
 * Download file to user's computer
 * 
 * @param {Uint8Array} data - File content
 * @param {string} filename - Desired filename
 */
export function downloadFile(data, filename) {
  const blob = new Blob([data], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Validate export parameters
 * 
 * @param {Object} params - Export parameters
 * @returns {Object} {valid, errors}
 */
export function validateExport(params) {
  const errors = [];

  if (!params.items || params.items.length === 0) {
    errors.push('No items to export');
  }

  if (!params.passphrase || params.passphrase.length < 8) {
    errors.push('Passphrase must be at least 8 characters');
  }

  if (!params.familyName || params.familyName.trim().length === 0) {
    errors.push('Family name is required');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Calculate export sizes
 * 
 * @param {Array} items - Items to export
 * @returns {Object} {archiveBytes, containerBytes, estimatedImgBytes}
 */
export function calculateExportSize(items) {
  // Rough estimate
  const archiveBytes = items.reduce((sum, item) => {
    const size = item.data instanceof Uint8Array 
      ? item.data.byteLength 
      : new TextEncoder().encode(item.data).byteLength;
    return sum + size + 100; // Add overhead per item
  }, 0);

  // Container adds ~1% overhead (salt, IV, tag, manifest)
  const containerBytes = Math.round(archiveBytes * 1.01);

  // FAT12 image is always 1.44 MB
  const imgBytes = 1_474_560;

  return { archiveBytes, containerBytes, imgBytes };
}
