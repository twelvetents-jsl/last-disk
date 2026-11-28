#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { webcrypto } from 'crypto';
import { TextDecoder, TextEncoder } from 'util';

const crypto = webcrypto;

/**
 * LDSK v1 Container format (big-endian):
 * magic "LDSK" (4) | version u8 = 1 | kdf u8 = 1 (PBKDF2-SHA256) | iterations u32 | salt (16) | iv (12)
 * | ciphertext length u32 | ciphertext (AES-GCM output, tag appended)
 *
 * Plaintext archive:
 * u32 manifestLength | manifest JSON (UTF-8) | file bytes concatenated
 */

const MAGIC = 'LDSK';
const VERSION = 1;
const KDF_PBKDF2_SHA256 = 1;
const MIN_ITERATIONS = 600000;
const MAX_ITERATIONS = 10000000;

/**
 * Read u32 big-endian from buffer at offset
 */
function readU32BE(buf, offset) {
  return (buf[offset] << 24) | (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3];
}

/**
 * Read u32 little-endian from buffer at offset
 */
function readU32LE(buf, offset) {
  return buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16) | (buf[offset + 3] << 24);
}

/**
 * Read u16 little-endian from buffer at offset
 */
function readU16LE(buf, offset) {
  return buf[offset] | (buf[offset + 1] << 8);
}

/**
 * Read u8 from buffer at offset
 */
function readU8(buf, offset) {
  return buf[offset];
}

/**
 * Extract LASTDISK.HTM from FAT12 image
 * FAT12 layout: 1 boot sector, 2 FATs × 9 sectors, 14 root-directory sectors, then data area
 * 1 sector = 512 bytes, 1 cluster = 1 sector
 */
function extractHTMFromImage(imgBuffer) {
  const SECTOR_SIZE = 512;
  const BOOT_SECTORS = 1;
  const FAT_SECTORS = 2 * 9; // 2 FATs × 9 sectors
  const ROOT_DIR_SECTORS = 14;
  const ROOT_DIR_OFFSET = (BOOT_SECTORS + FAT_SECTORS) * SECTOR_SIZE;
  const DATA_AREA_OFFSET = (BOOT_SECTORS + FAT_SECTORS + ROOT_DIR_SECTORS) * SECTOR_SIZE;

  // Parse root directory to find LASTDISK.HTM
  // Each directory entry is 32 bytes
  const rootDirBuffer = imgBuffer.slice(ROOT_DIR_OFFSET, ROOT_DIR_OFFSET + ROOT_DIR_SECTORS * SECTOR_SIZE);

  let htmEntry = null;
  for (let i = 0; i < 224; i++) { // 224 max entries in root directory
    const entryOffset = i * 32;
    if (entryOffset + 32 > rootDirBuffer.length) break;

    const entry = rootDirBuffer.slice(entryOffset, entryOffset + 32);
    
    // Check if entry is free or end of directory
    if (entry[0] === 0x00 || entry[0] === 0xe5) continue;

    // Extract filename (8 bytes) and extension (3 bytes)
    const name = entry.slice(0, 8).toString('latin1').trimEnd();
    const ext = entry.slice(8, 11).toString('latin1').trimEnd();
    const fullName = ext ? `${name}.${ext}` : name;

    // Look for LASTDISK.HTM
    if (fullName.toUpperCase() === 'LASTDISK.HTM') {
      // Read file size (u32 little-endian at offset 28), starting cluster (u16 little-endian at offset 26)
      const fileSize = readU32LE(entry, 28);
      const startCluster = readU16LE(entry, 26);
      
      htmEntry = { fileSize, startCluster };
      break;
    }
  }

  if (!htmEntry) {
    throw new Error('LASTDISK.HTM not found in FAT12 image');
  }

  // Read file from data area
  const { fileSize, startCluster } = htmEntry;
  const fileOffset = DATA_AREA_OFFSET + (startCluster - 2) * SECTOR_SIZE;
  
  if (fileOffset + fileSize > imgBuffer.length) {
    throw new Error('LASTDISK.HTM file extends beyond image');
  }

  return imgBuffer.slice(fileOffset, fileOffset + fileSize);
}

/**
 * Extract base64 container from HTM file
 * HTM contains embedded base64 in an HTML comment immediately before </body>
 */
function extractContainerFromHTM(htmBuffer) {
  const htmText = htmBuffer.toString('utf-8');
  
  // Look for base64 data in an HTML comment near the closing </body> tag
  // Pattern: <!-- LDSK:data:application/octet-stream;base64,<base64data> --> </body>
  const match = htmText.match(/<!--\s*LDSK:data:application\/octet-stream;base64,([A-Za-z0-9+/=]+)\s*-->\s*<\/body>/i);
  if (match && match[1]) {
    return Buffer.from(match[1], 'base64');
  }

  // Alternative: look for plain base64 in a script tag with id="ldsk"
  const scriptMatch = htmText.match(/<script[^>]*id=["\']?ldsk["\']?[^>]*>([A-Za-z0-9+/=]+)<\/script>/i);
  if (scriptMatch && scriptMatch[1]) {
    return Buffer.from(scriptMatch[1], 'base64');
  }

  throw new Error('No base64 container found in HTM file');
}

/**
 * Parse LDSK v1 header and extract components
 */
function parseLDSKContainer(containerBuffer) {
  let offset = 0;

  // Magic
  const magic = containerBuffer.slice(offset, offset + 4).toString('latin1');
  if (magic !== MAGIC) {
    throw new Error(`Invalid magic: expected '${MAGIC}', got '${magic}'`);
  }
  offset += 4;

  // Version
  const version = readU8(containerBuffer, offset);
  if (version !== VERSION) {
    throw new Error(`Unsupported version: ${version}`);
  }
  offset += 1;

  // KDF algorithm
  const kdf = readU8(containerBuffer, offset);
  if (kdf !== KDF_PBKDF2_SHA256) {
    throw new Error(`Unsupported KDF: ${kdf}`);
  }
  offset += 1;

  // Iterations
  const iterations = readU32BE(containerBuffer, offset);
  if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new Error(`Iteration count ${iterations} out of bounds [${MIN_ITERATIONS}, ${MAX_ITERATIONS}]`);
  }
  offset += 4;

  // Salt
  const salt = containerBuffer.slice(offset, offset + 16);
  offset += 16;

  // IV
  const iv = containerBuffer.slice(offset, offset + 12);
  offset += 12;

  // Ciphertext length
  const ciphertextLength = readU32BE(containerBuffer, offset);
  offset += 4;

  // Ciphertext (includes AES-GCM tag)
  const ciphertext = containerBuffer.slice(offset, offset + ciphertextLength);

  if (offset + ciphertextLength !== containerBuffer.length) {
    throw new Error('Ciphertext length mismatch');
  }

  return { iterations, salt, iv, ciphertext };
}

/**
 * Derive AES-256 key from passphrase using PBKDF2-HMAC-SHA256
 */
async function deriveKey(passphrase, salt, iterations) {
  const encoder = new TextEncoder();
  const passphraseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    passphraseKey,
    256 // 256-bit key for AES-256
  );

  return crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['decrypt']);
}

/**
 * Decrypt AES-GCM ciphertext with header as additional data
 */
async function decryptAESGCM(key, iv, aad, ciphertext) {
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      key,
      ciphertext
    );
    return Buffer.from(plaintext);
  } catch (err) {
    throw new Error('Wrong passphrase or damaged disk.');
  }
}

/**
 * Compute SHA-256 hash
 */
async function sha256(data) {
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Buffer.from(hash).toString('hex');
}

/**
 * Unpack archive and verify SHA-256 for each file
 */
async function unpackArchive(archiveBuffer) {
  let offset = 0;

  // Read manifest length (u32 big-endian)
  const manifestLength = readU32BE(archiveBuffer, offset);
  offset += 4;

  // Read manifest JSON
  const manifestBuffer = archiveBuffer.slice(offset, offset + manifestLength);
  const manifestText = manifestBuffer.toString('utf-8');
  const manifest = JSON.parse(manifestText);
  offset += manifestLength;

  // Verify each file and compute actual SHA-256
  const results = [];
  for (const item of manifest) {
    const fileData = archiveBuffer.slice(offset, offset + item.size);
    const actualSha256 = await sha256(fileData);

    if (actualSha256 !== item.sha256) {
      throw new Error(
        `SHA-256 mismatch for '${item.name}': expected ${item.sha256}, got ${actualSha256}`
      );
    }

    results.push({
      ...item,
      verified: true,
      sha256: actualSha256
    });

    offset += item.size;
  }

  if (offset !== archiveBuffer.length) {
    throw new Error('Archive buffer size mismatch after unpacking');
  }

  return results;
}

/**
 * Main entry point
 */
async function main() {
  if (process.argv.length !== 4) {
    console.error('Usage: open.mjs <LASTDISK.HTM|LASTDISK.IMG> <passphrase>');
    process.exit(1);
  }

  const filePath = process.argv[2];
  const passphrase = process.argv[3];

  try {
    // Read file
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    const fileBuffer = fs.readFileSync(filePath);
    let containerBuffer;

    // Determine if it's HTM or IMG based on file extension
    const ext = path.extname(filePath).toUpperCase();
    if (ext === '.HTM' || ext === '.HTML') {
      containerBuffer = extractContainerFromHTM(fileBuffer);
    } else if (ext === '.IMG') {
      const htmBuffer = extractHTMFromImage(fileBuffer);
      containerBuffer = extractContainerFromHTM(htmBuffer);
    } else {
      throw new Error('File must be .HTM or .IMG');
    }

    // Parse LDSK container
    const { iterations, salt, iv, ciphertext } = parseLDSKContainer(containerBuffer);

    // Reconstruct AAD (header without ciphertext)
    const headerBuffer = Buffer.alloc(4 + 1 + 1 + 4 + 16 + 12);
    let headerOffset = 0;
    headerBuffer.write(MAGIC, headerOffset, 4, 'latin1');
    headerOffset += 4;
    headerBuffer[headerOffset] = VERSION;
    headerOffset += 1;
    headerBuffer[headerOffset] = KDF_PBKDF2_SHA256;
    headerOffset += 1;
    headerBuffer[headerOffset] = (iterations >>> 24) & 0xff;
    headerBuffer[headerOffset + 1] = (iterations >>> 16) & 0xff;
    headerBuffer[headerOffset + 2] = (iterations >>> 8) & 0xff;
    headerBuffer[headerOffset + 3] = iterations & 0xff;
    headerOffset += 4;
    salt.copy(headerBuffer, headerOffset);
    headerOffset += 16;
    iv.copy(headerBuffer, headerOffset);

    // Derive key
    const key = await deriveKey(passphrase, salt, iterations);

    // Decrypt
    const archiveBuffer = await decryptAESGCM(key, iv, headerBuffer, ciphertext);

    // Unpack and verify
    const manifest = await unpackArchive(archiveBuffer);

    // Output as JSON
    console.log(JSON.stringify(manifest, null, 2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

main();
