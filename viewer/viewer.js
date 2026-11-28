/**
 * viewer.js - Self-opening disk viewer
 * 
 * Embedded in every LASTDISK.HTM export.
 * Decrypts LDSK container and displays contents.
 * No external dependencies, works offline.
 * ~24 KB unminified.
 */

// Extract container from page (will be base64-encoded in HTML comment)
function extractContainer() {
  const html = document.documentElement.outerHTML;
  const match = html.match(/<!--LDSK:([A-Za-z0-9+/=]+)-->/);
  if (!match) {
    showError('Container not found in this file.');
    return null;
  }
  try {
    const base64 = match[1];
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes;
  } catch (err) {
    showError('Failed to decode container.');
    return null;
  }
}

/**
 * Decrypt disk with passphrase
 */
async function decryptDisk() {
  const passphraseInput = document.getElementById('passphrase');
  const passphrase = passphraseInput.value;

  if (!passphrase) {
    showError('Please enter a passphrase.');
    return;
  }

  document.getElementById('error-message').classList.add('hidden');

  try {
    // Extract container from HTML
    const container = extractContainer();
    if (!container) return;

    // Decrypt
    const archive = await decryptContainer(container, passphrase);
    if (!archive) return;

    // Parse and display
    await displayArchive(archive);

    // Clear passphrase input for security
    passphraseInput.value = '';

    // Show contents
    document.getElementById('locked-view').classList.add('hidden');
    document.getElementById('unlocked-view').classList.remove('hidden');
  } catch (err) {
    showError('Wrong passphrase or damaged disk.');
  }
}

/**
 * Decrypt LDSK container
 * 
 * @param {Uint8Array} container - LDSK v1 container
 * @param {string} passphrase - User passphrase
 * @returns {Promise<Uint8Array>} Decrypted archive
 * @throws {Error} If decryption fails
 */
async function decryptContainer(container, passphrase) {
  if (container.byteLength < 46) {
    throw new Error('Container too short');
  }

  let offset = 0;

  // Parse header
  const magic = new TextDecoder().decode(container.slice(0, 4));
  if (magic !== 'LDSK') throw new Error('Invalid magic');
  offset += 4;

  const version = container[offset];
  if (version !== 1) throw new Error(`Unsupported version: ${version}`);
  offset += 1;

  const kdf = container[offset];
  if (kdf !== 1) throw new Error(`Unsupported KDF: ${kdf}`);
  offset += 1;

  // Parse iterations (big-endian u32)
  const iterations =
    (container[offset] << 24) |
    (container[offset + 1] << 16) |
    (container[offset + 2] << 8) |
    container[offset + 3];
  offset += 4;

  // Check iterations (production: 600,000 - 10,000,000)
  if (iterations < 600_000 || iterations > 10_000_000) {
    throw new Error('Invalid iteration count (possible downgrade attack)');
  }

  // Extract salt (16 bytes)
  const salt = container.slice(offset, offset + 16);
  offset += 16;

  // Extract IV (12 bytes)
  const iv = container.slice(offset, offset + 12);
  offset += 12;

  // Parse ciphertext length (big-endian u32)
  const ctLen =
    (container[offset] << 24) |
    (container[offset + 1] << 16) |
    (container[offset + 2] << 8) |
    container[offset + 3];
  offset += 4;

  // Extract ciphertext
  const ciphertext = container.slice(offset, offset + ctLen);

  if (offset + ctLen !== container.byteLength) {
    throw new Error('Container size mismatch');
  }

  // Build header for AAD
  const header = container.slice(0, 38);

  // Derive key
  const passphraseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations,
    },
    passphraseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  // Decrypt
  const plaintext = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: header,
    },
    key,
    ciphertext
  );

  return new Uint8Array(plaintext);
}

/**
 * Parse and display archive contents
 * 
 * @param {Uint8Array} archive - Decrypted archive
 */
async function displayArchive(archive) {
  if (archive.byteLength < 4) {
    throw new Error('Archive too short');
  }

  let offset = 0;

  // Read manifest length
  const len =
    (archive[offset] << 24) |
    (archive[offset + 1] << 16) |
    (archive[offset + 2] << 8) |
    archive[offset + 3];
  offset += 4;

  if (offset + len > archive.byteLength) {
    throw new Error('Manifest length exceeds archive');
  }

  // Parse manifest
  const manifestBytes = archive.slice(offset, offset + len);
  const manifestJson = new TextDecoder().decode(manifestBytes);
  const manifest = JSON.parse(manifestJson);
  offset += len;

  if (!Array.isArray(manifest)) {
    throw new Error('Manifest must be an array');
  }

  // Extract and verify files
  const fileList = document.getElementById('file-list');
  fileList.innerHTML = '';

  const dataStart = offset;

  for (const entry of manifest) {
    const fileStart = dataStart + entry.offset;
    const fileEnd = fileStart + entry.size;

    if (fileEnd > archive.byteLength) {
      throw new Error(`File "${entry.name}" extends beyond archive`);
    }

    const fileData = archive.slice(fileStart, fileEnd);

    // Verify SHA-256
    const computedHash = await sha256(fileData);
    if (computedHash !== entry.sha256) {
      throw new Error(`SHA-256 mismatch for "${entry.name}"`);
    }

    // Display file entry
    const item = document.createElement('div');
    item.className = 'file-item';
    item.innerHTML = `
      <div class="file-name">${escapeHtml(entry.name)}</div>
      <div class="file-size">${formatBytes(entry.size)} (SHA-256: ${entry.sha256.slice(0, 16)}...)</div>
    `;
    fileList.appendChild(item);
  }
}

/**
 * Compute SHA-256 hash
 * 
 * @param {Uint8Array} data - Input data
 * @returns {Promise<string>} Hex-encoded hash
 */
async function sha256(data) {
  const buffer = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Format bytes as human-readable size
 * 
 * @param {number} bytes - Byte count
 * @returns {string} Formatted size
 */
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 10) / 10 + ' ' + sizes[i];
}

/**
 * Escape HTML special characters
 * 
 * @param {string} text - Text to escape
 * @returns {string} Escaped text
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Show error message
 * 
 * @param {string} message - Error message
 */
function showError(message) {
  const errorEl = document.getElementById('error-message');
  errorEl.textContent = message;
  errorEl.classList.remove('hidden');
}

/**
 * Placeholder for download function
 */
function downloadFile() {
  alert('Download functionality would be implemented here.');
}

// Set up event listeners
document.addEventListener('DOMContentLoaded', () => {
  const passphraseInput = document.getElementById('passphrase');
  if (passphraseInput) {
    passphraseInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') decryptDisk();
    });
  }
});
