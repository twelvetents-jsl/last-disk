/**
 * src/lib/container.js - LDSK container format: pack/unpack archive with manifest and SHA-256
 * 
 * Archive format (plaintext before encryption):
 *   u32 manifestLength (big-endian) | manifest (UTF-8 JSON) | file bytes concatenated
 * 
 * Manifest structure (JSON):
 *   [
 *     {name: "file1.txt", type: "text", size: 1024, offset: 0, sha256: "hexstring"},
 *     ...
 *   ]
 */

/**
 * Compute SHA-256 hash of data using WebCrypto
 * 
 * @param {Uint8Array} data - Input data
 * @returns {Promise<string>} Hex-encoded SHA-256 hash
 */
export async function sha256(data) {
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  // Convert to hex string
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Pack files into an archive with manifest
 * 
 * Format:
 *   u32 manifestLength | manifest JSON | file data concatenated
 * 
 * @param {Array<Object>} files - Array of {name, type, data} where data is Uint8Array
 * @returns {Promise<Uint8Array>} Packed archive
 */
export async function pack(files) {
  // Build manifest
  const manifest = [];
  let offset = 0;

  for (const file of files) {
    const dataBytes = file.data instanceof Uint8Array 
      ? file.data 
      : new TextEncoder().encode(file.data);
    
    manifest.push({
      name: file.name,
      type: file.type || 'binary',
      size: dataBytes.byteLength,
      offset,
      sha256: await sha256(dataBytes),
    });

    offset += dataBytes.byteLength;
  }

  // Encode manifest as JSON
  const manifestJson = JSON.stringify(manifest);
  const manifestBytes = new TextEncoder().encode(manifestJson);

  // Calculate total size: 4 (length) + manifest + data
  let totalData = offset; // Data bytes
  const totalSize = 4 + manifestBytes.byteLength + totalData;

  // Build archive
  const archive = new Uint8Array(totalSize);
  let writeOffset = 0;

  // Write manifest length (big-endian u32)
  const len = manifestBytes.byteLength;
  archive[writeOffset] = (len >>> 24) & 0xFF;
  archive[writeOffset + 1] = (len >>> 16) & 0xFF;
  archive[writeOffset + 2] = (len >>> 8) & 0xFF;
  archive[writeOffset + 3] = len & 0xFF;
  writeOffset += 4;

  // Write manifest
  archive.set(manifestBytes, writeOffset);
  writeOffset += manifestBytes.byteLength;

  // Write file data
  for (const file of files) {
    const dataBytes = file.data instanceof Uint8Array 
      ? file.data 
      : new TextEncoder().encode(file.data);
    archive.set(dataBytes, writeOffset);
    writeOffset += dataBytes.byteLength;
  }

  return archive;
}

/**
 * Unpack an archive and verify SHA-256 hashes
 * 
 * @param {Uint8Array} archive - Packed archive
 * @returns {Promise<Object>} {manifest, files} where files is {name, type, data, sha256}
 * @throws {Error} If archive format is invalid or SHA-256 mismatch
 */
export async function unpack(archive) {
  if (archive.byteLength < 4) {
    throw new Error('Archive too short');
  }

  let readOffset = 0;

  // Read manifest length (big-endian u32)
  const len =
    (archive[readOffset] << 24) |
    (archive[readOffset + 1] << 16) |
    (archive[readOffset + 2] << 8) |
    archive[readOffset + 3];
  readOffset += 4;

  if (readOffset + len > archive.byteLength) {
    throw new Error('Manifest length exceeds archive size');
  }

  // Read and parse manifest
  const manifestBytes = archive.slice(readOffset, readOffset + len);
  const manifestJson = new TextDecoder().decode(manifestBytes);
  let manifest;

  try {
    manifest = JSON.parse(manifestJson);
  } catch (err) {
    throw new Error('Invalid manifest JSON');
  }

  if (!Array.isArray(manifest)) {
    throw new Error('Manifest must be an array');
  }

  readOffset += len;

  // Extract and verify files
  const files = [];
  const dataStart = readOffset;

  for (const entry of manifest) {
    if (typeof entry.name !== 'string' || entry.size < 0 || entry.offset < 0) {
      throw new Error('Invalid manifest entry');
    }

    const fileStart = dataStart + entry.offset;
    const fileEnd = fileStart + entry.size;

    if (fileEnd > archive.byteLength) {
      throw new Error(`File "${entry.name}" extends beyond archive`);
    }

    const fileData = archive.slice(fileStart, fileEnd);

    // Verify SHA-256
    const computedHash = await sha256(fileData);
    if (computedHash !== entry.sha256) {
      throw new Error(`SHA-256 mismatch for "${entry.name}": expected ${entry.sha256}, got ${computedHash}`);
    }

    files.push({
      name: entry.name,
      type: entry.type || 'binary',
      data: fileData,
      sha256: entry.sha256,
    });
  }

  return { manifest, files };
}

/**
 * Verify archive integrity without unpacking
 * 
 * @param {Uint8Array} archive - Packed archive
 * @returns {Promise<boolean>} True if archive is valid
 */
export async function verify(archive) {
  try {
    await unpack(archive);
    return true;
  } catch (err) {
    return false;
  }
}
