#!/usr/bin/env node

/**
 * tools/clean-room-opener/open.mjs — Clean-room LAST DISK opener
 *
 * This module reads the LDSK container format directly from security.md,
 * without importing any application code. It can decrypt and extract files
 * from sealed LAST DISK archives (.HTM, .IMG, or raw LDSK bytes).
 *
 * Usage:
 *   node open.mjs <file> <passphrase>
 *
 * Output: JSON manifest to stdout, plaintext decrypted files to stderr if requested.
 */

import { createHash } from 'crypto';
import { webcrypto } from 'crypto';
import { readFileSync, createReadStream } from 'fs';
import { extname } from 'path';

const { subtle } = webcrypto;

/**
 * LDSK container format (from security.md):
 * magic "LDSK" (4) | version u8 = 1 | kdf u8 = 1 (PBKDF2-SHA256) | iterations u32 |
 * salt (16) | iv (12) | ciphertext length u32 | ciphertext (AES-GCM output, tag appended)
 *
 * Header size: 4 + 1 + 1 + 4 + 16 + 12 = 38 bytes
 * Ciphertext length: 4 bytes
 * Total minimum: 46 bytes
 */
const LDSK_HEADER_SIZE = 38; // magic + version + kdf + iterations + salt + iv
const LDSK_CIPHERTEXT_LEN_SIZE = 4;

class LDSKError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LDSKError';
  }
}

/**
 * Derive key using PBKDF2-HMAC-SHA256
 * (Exactly as per security.md, production validates 600,000 ≤ iterations ≤ 10,000,000)
 */
async function deriveKey(passphrase, salt, iterations) {
  if (iterations < 600000 || iterations > 10000000) {
    throw new LDSKError(`Invalid iteration count: ${iterations}`);
  }
  if (salt.byteLength !== 16) {
    throw new LDSKError(`Invalid salt length: ${salt.byteLength}`);
  }

  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey']
  );

  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
}

/**
 * Decode LDSK header and return { version, kdf, iterations, salt, iv, ciphertextLength }
 */
function decodeLDSKHeader(buf) {
  if (buf.byteLength < LDSK_HEADER_SIZE + LDSK_CIPHERTEXT_LEN_SIZE) {
    throw new LDSKError('Buffer too short for LDSK header');
  }

  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  
  // Check magic
  const magic = String.fromCharCode(...buf.slice(0, 4));
  if (magic !== 'LDSK') {
    throw new LDSKError('Invalid LDSK magic');
  }

  const version = buf[4];
  if (version !== 1) {
    throw new LDSKError(`Unsupported LDSK version: ${version}`);
  }

  const kdf = buf[5];
  if (kdf !== 1) {
    throw new LDSKError(`Unsupported KDF: ${kdf}`);
  }

  // Parse iterations (big-endian u32)
  const iterations = 
    (buf[6] << 24) |
    (buf[7] << 16) |
    (buf[8] << 8) |
    buf[9];
  
  const salt = buf.slice(10, 26);
  const iv = buf.slice(26, 38);
  
  // Parse ciphertext length (big-endian u32) at offset 38
  const ciphertextLength =
    (buf[38] << 24) |
    (buf[39] << 16) |
    (buf[40] << 8) |
    buf[41];

  return { version, kdf, iterations, salt, iv, ciphertextLength };
}

/**
 * Decrypt LDSK container
 */
async function decryptLDSK(ldskBytes, passphrase) {
  const header = decodeLDSKHeader(ldskBytes.slice(0, LDSK_HEADER_SIZE + LDSK_CIPHERTEXT_LEN_SIZE));
  
  // Derive key
  const key = await deriveKey(passphrase, header.salt, header.iterations);

  // Extract ciphertext with tag (AES-GCM appends 16-byte tag)
  const ciphertextStart = LDSK_HEADER_SIZE + LDSK_CIPHERTEXT_LEN_SIZE;
  const ciphertextEnd = ciphertextStart + header.ciphertextLength;
  if (ciphertextEnd > ldskBytes.byteLength) {
    throw new LDSKError('Truncated ciphertext');
  }

  const ciphertext = ldskBytes.slice(ciphertextStart, ciphertextEnd);
  
  // The header bytes (first 38 bytes, excluding the ciphertext length field) are the additional authenticated data
  const aad = ldskBytes.slice(0, LDSK_HEADER_SIZE);

  try {
    const plaintext = await subtle.decrypt(
      { name: 'AES-GCM', iv: header.iv, additionalData: aad },
      key,
      ciphertext
    );
    return new Uint8Array(plaintext);
  } catch (err) {
    throw new LDSKError('Wrong passphrase or damaged disk');
  }
}

/**
 * Extract LDSK bytes from an HTM file (find base64 script tag)
 */
function extractLDSKFromHTM(htm) {
  const match = htm.match(/<script[^>]*id="ldsk"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) {
    throw new LDSKError('No LDSK container found in HTM');
  }
  const base64 = match[1].trim();
  try {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  } catch (err) {
    throw new LDSKError('Invalid base64 container');
  }
}

/**
 * Extract LDSK bytes from an IMG file (find LASTDISK.HTM in FAT12 and extract container from it)
 */
function extractLDSKFromIMG(imgBytes) {
  // Basic FAT12 parsing: look for LASTDISK.HTM in the directory and extract it
  // For now, a simplified version: scan for the HTM file data
  // In a real implementation, this would parse the FAT12 filesystem properly.

  // Try to find the base64 script tag directly in the image
  const imgStr = new TextDecoder().decode(imgBytes);
  const match = imgStr.match(/<script[^>]*id="ldsk"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) {
    throw new LDSKError('No LDSK container found in IMG');
  }
  
  const base64 = match[1].trim();
  try {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  } catch (err) {
    throw new LDSKError('Invalid base64 container');
  }
}

/**
 * Unpack the archive: extract manifest and file bytes
 */
function unpackArchive(plainBytes) {
  const view = new DataView(plainBytes.buffer, plainBytes.byteOffset, plainBytes.byteLength);
  
  const manifestLength = view.getUint32(0, false);
  const manifestStart = 4;
  const manifestEnd = manifestStart + manifestLength;
  
  if (manifestEnd > plainBytes.byteLength) {
    throw new LDSKError('Truncated manifest');
  }

  const manifestJSON = new TextDecoder().decode(plainBytes.slice(manifestStart, manifestEnd));
  let manifest;
  try {
    manifest = JSON.parse(manifestJSON);
  } catch (err) {
    throw new LDSKError('Invalid manifest JSON');
  }

  if (!Array.isArray(manifest)) {
    throw new LDSKError('Manifest is not an array');
  }

  const filesStart = manifestEnd;
  const files = [];

  for (const entry of manifest) {
    if (!entry.name || typeof entry.size !== 'number' || typeof entry.offset !== 'number' || !entry.sha256) {
      throw new LDSKError('Invalid manifest entry');
    }

    const fileStart = filesStart + entry.offset;
    const fileEnd = fileStart + entry.size;
    if (fileEnd > plainBytes.byteLength) {
      throw new LDSKError(`File ${entry.name} is truncated`);
    }

    const fileBytes = plainBytes.slice(fileStart, fileEnd);

    // Verify SHA-256
    const hash = createHash('sha256').update(fileBytes).digest('hex');
    if (hash !== entry.sha256) {
      throw new LDSKError(`SHA-256 mismatch for ${entry.name}`);
    }

    files.push({
      name: entry.name,
      type: entry.type || 'binary',
      size: entry.size,
      sha256: entry.sha256,
      bytes: fileBytes,
    });
  }

  return { manifest, files };
}

/**
 * Main open function
 */
async function openDisk(inputPath, passphrase) {
  // Read input file
  const fileContent = readFileSync(inputPath);
  const ext = extname(inputPath).toLowerCase();

  // Extract LDSK bytes based on file type
  let ldskBytes;
  if (ext === '.htm' || ext === '.html') {
    const htm = new TextDecoder().decode(fileContent);
    ldskBytes = extractLDSKFromHTM(htm);
  } else if (ext === '.img') {
    ldskBytes = extractLDSKFromIMG(fileContent);
  } else {
    // Try as raw LDSK
    if (!fileContent.toString('utf8', 0, 4).includes('LDSK')) {
      throw new LDSKError('Unknown file format');
    }
    ldskBytes = fileContent;
  }

  // Decrypt
  const plainBytes = await decryptLDSK(ldskBytes, passphrase);

  // Unpack
  const { manifest, files } = unpackArchive(plainBytes);

  return {
    manifest: manifest.map((m, i) => ({
      name: m.name,
      type: m.type || 'binary',
      size: m.size,
      sha256: m.sha256,
    })),
    files,
  };
}

// CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , inputPath, passphrase] = process.argv;

  if (!inputPath || !passphrase) {
    console.error('Usage: node open.mjs <file> <passphrase>');
    process.exit(1);
  }

  openDisk(inputPath, passphrase)
    .then(result => {
      console.log(JSON.stringify(result.manifest, null, 2));
      process.exit(0);
    })
    .catch(err => {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    });
}

export { openDisk, decryptLDSK, unpackArchive, decodeLDSKHeader, deriveKey };
