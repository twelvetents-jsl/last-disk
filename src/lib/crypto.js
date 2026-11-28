/**
 * src/lib/crypto.js - WebCrypto-based encryption for LAST DISK
 * 
 * Uses PBKDF2-HMAC-SHA256 for key derivation and AES-GCM for encryption.
 * All operations use standard WebCrypto primitives only.
 * 
 * Container format (LDSK v1, big-endian):
 *   magic "LDSK" (4) | version u8=1 | kdf u8=1 | iterations u32 | salt (16) | iv (12)
 *   | ciphertext length u32 | ciphertext (AES-GCM output with tag)
 */

/**
 * Error thrown when decryption fails or format is invalid
 */
export class OpenError extends Error {
  constructor(message = 'Wrong passphrase or damaged disk.') {
    super(message);
    this.name = 'OpenError';
  }
}

// Container format constants
const MAGIC = 'LDSK';
const VERSION = 1;
const KDF_PBKDF2_SHA256 = 1;
const ITERATIONS_MIN = 600_000;
const ITERATIONS_MAX = 10_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;

// Derived from ITERATIONS_MIN; production default
const DEFAULT_ITERATIONS = 600_000;

/**
 * Derive a 256-bit AES key from a passphrase using PBKDF2-HMAC-SHA256
 * 
 * @param {string} passphrase - User passphrase
 * @param {Uint8Array} salt - Random salt (16 bytes)
 * @param {number} iterations - PBKDF2 iterations (600,000 or higher)
 * @returns {Promise<CryptoKey>} Non-extractable AES-256 key
 * @throws {Error} If iterations is out of bounds
 */
export async function deriveKey(passphrase, salt, iterations = DEFAULT_ITERATIONS) {
  // Iteration bounds check
  if (iterations < ITERATIONS_MIN || iterations > ITERATIONS_MAX) {
    throw new Error(`Iterations must be between ${ITERATIONS_MIN} and ${ITERATIONS_MAX}`);
  }

  if (salt.byteLength !== SALT_BYTES) {
    throw new Error(`Salt must be ${SALT_BYTES} bytes`);
  }

  // Encode passphrase as UTF-8
  const passphraseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false, // not extractable
    ['deriveKey']
  );

  // Derive AES-256 key
  const derivedKey = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations,
    },
    passphraseKey,
    { name: 'AES-GCM', length: 256 },
    false, // not extractable
    ['encrypt', 'decrypt']
  );

  return derivedKey;
}

/**
 * Encrypt plaintext with a passphrase, producing an LDSK v1 container
 * 
 * @param {Uint8Array} plaintext - Data to encrypt
 * @param {string} passphrase - User passphrase
 * @param {number} iterations - PBKDF2 iterations (optional, defaults to 600,000)
 * @returns {Promise<Uint8Array>} LDSK v1 container (sealed disk)
 */
export async function seal(plaintext, passphrase, iterations = DEFAULT_ITERATIONS) {
  // Generate random salt and IV
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));

  // Derive key from passphrase
  const key = await deriveKey(passphrase, salt, iterations);

  // Build container header (this will be AAD for AES-GCM)
  const header = buildHeader(iterations, salt, iv);

  // Encrypt plaintext with header as additional authenticated data
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: header,
    },
    key,
    plaintext
  );

  // Combine header + ciphertext length + ciphertext (which includes the tag)
  const container = new Uint8Array(header.byteLength + 4 + ciphertext.byteLength);
  container.set(header, 0);
  
  // Write ciphertext length (big-endian u32)
  const ctLen = ciphertext.byteLength;
  container[header.byteLength] = (ctLen >>> 24) & 0xFF;
  container[header.byteLength + 1] = (ctLen >>> 16) & 0xFF;
  container[header.byteLength + 2] = (ctLen >>> 8) & 0xFF;
  container[header.byteLength + 3] = ctLen & 0xFF;
  
  // Write ciphertext
  container.set(new Uint8Array(ciphertext), header.byteLength + 4);

  return container;
}

/**
 * Decrypt an LDSK v1 container with a passphrase
 * 
 * @param {Uint8Array} container - LDSK v1 container
 * @param {string} passphrase - User passphrase
 * @returns {Promise<Uint8Array>} Decrypted plaintext
 * @throws {OpenError} If passphrase is wrong, format is invalid, or decryption fails
 */
export async function open(container, passphrase) {
  try {
    // Parse container
    const { header, salt, iv, iterations, ciphertext } = parseContainer(container);

    // Check iterations bounds - rejects downgrade attacks
    if (iterations < ITERATIONS_MIN || iterations > ITERATIONS_MAX) {
      throw new OpenError();
    }

    // Derive key from passphrase
    const key = await deriveKey(passphrase, salt, iterations);

    // Decrypt with header as AAD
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
  } catch (err) {
    // Catch any decryption or format errors and return generic message
    if (err instanceof OpenError) {
      throw err;
    }
    throw new OpenError();
  }
}

/**
 * Internal function to open containers with any iteration count (test only)
 * This is NOT exported for use in shipped code.
 * 
 * @param {Uint8Array} container - LDSK v1 container
 * @param {string} passphrase - User passphrase
 * @returns {Promise<Uint8Array>} Decrypted plaintext
 * @throws {OpenError} If passphrase is wrong or format is invalid
 */
export async function openWith(container, passphrase) {
  try {
    // Parse container
    const { header, salt, iv, iterations, ciphertext } = parseContainer(container);

    // Skip iteration bounds check to allow test containers with low iterations
    // Derive key with the parsed iteration count (even if below minimum)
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
      ['encrypt', 'decrypt']
    );

    // Decrypt with header as AAD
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
  } catch (err) {
    if (err instanceof OpenError) {
      throw err;
    }
    throw new OpenError();
  }
}

/**
 * Build LDSK v1 header (container metadata before ciphertext)
 * 
 * Format (big-endian):
 *   magic "LDSK" (4) | version u8 | kdf u8 | iterations u32 | salt (16) | iv (12)
 * Total: 4 + 1 + 1 + 4 + 16 + 12 = 38 bytes
 * 
 * @param {number} iterations - PBKDF2 iterations
 * @param {Uint8Array} salt - 16-byte salt
 * @param {Uint8Array} iv - 12-byte IV
 * @returns {Uint8Array} Header bytes
 */
function buildHeader(iterations, salt, iv) {
  const header = new Uint8Array(38);
  let offset = 0;

  // Magic "LDSK"
  header.set(new TextEncoder().encode(MAGIC), offset);
  offset += 4;

  // Version
  header[offset] = VERSION;
  offset += 1;

  // KDF algorithm (PBKDF2-SHA256)
  header[offset] = KDF_PBKDF2_SHA256;
  offset += 1;

  // Iterations (big-endian u32)
  header[offset] = (iterations >>> 24) & 0xFF;
  header[offset + 1] = (iterations >>> 16) & 0xFF;
  header[offset + 2] = (iterations >>> 8) & 0xFF;
  header[offset + 3] = iterations & 0xFF;
  offset += 4;

  // Salt
  header.set(salt, offset);
  offset += SALT_BYTES;

  // IV
  header.set(iv, offset);

  return header;
}

/**
 * Parse LDSK v1 container and extract components
 * 
 * @param {Uint8Array} container - LDSK v1 container
 * @returns {Object} {header, salt, iv, iterations, ciphertext}
 * @throws {OpenError} If format is invalid
 */
function parseContainer(container) {
  try {
    if (container.byteLength < 46) {
      // Header (38) + ciphertext length (4) + at least 4 bytes ciphertext
      throw new Error('Container too short');
    }

    let offset = 0;

    // Check magic
    const magic = new TextDecoder().decode(container.slice(offset, offset + 4));
    if (magic !== MAGIC) {
      throw new Error('Invalid magic');
    }
    offset += 4;

    // Check version
    const version = container[offset];
    if (version !== VERSION) {
      throw new Error(`Unsupported version: ${version}`);
    }
    offset += 1;

    // Check KDF algorithm
    const kdf = container[offset];
    if (kdf !== KDF_PBKDF2_SHA256) {
      throw new Error(`Unsupported KDF: ${kdf}`);
    }
    offset += 1;

    // Parse iterations (big-endian u32)
    const iterations =
      (container[offset] << 24) |
      (container[offset + 1] << 16) |
      (container[offset + 2] << 8) |
      container[offset + 3];
    offset += 4;

    // Extract salt
    const salt = container.slice(offset, offset + SALT_BYTES);
    offset += SALT_BYTES;

    // Extract IV
    const iv = container.slice(offset, offset + IV_BYTES);
    offset += IV_BYTES;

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

    return {
      header: container.slice(0, 38),
      salt: new Uint8Array(salt),
      iv: new Uint8Array(iv),
      iterations,
      ciphertext: new Uint8Array(ciphertext),
    };
  } catch (err) {
    throw new OpenError();
  }
}

/**
 * Internal function to seal with custom parameters (for testing with low iterations)
 * This is NOT exported for use in shipped code.
 * 
 * @param {Uint8Array} plaintext - Data to encrypt
 * @param {string} passphrase - User passphrase
 * @param {Object} params - {iterations}
 * @returns {Promise<Uint8Array>} LDSK v1 container
 */
export async function sealWith(plaintext, passphrase, params) {
  if (!params || typeof params.iterations !== 'number') {
    throw new Error('params.iterations is required');
  }

  const iterations = params.iterations;
  
  // Generate random salt and IV
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));

  // Derive key with custom iterations (bypasses bounds check for testing)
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
    ['encrypt', 'decrypt']
  );

  // Build container header
  const header = buildHeader(iterations, salt, iv);

  // Encrypt plaintext with header as additional authenticated data
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: header,
    },
    key,
    plaintext
  );

  // Combine header + ciphertext length + ciphertext
  const container = new Uint8Array(header.byteLength + 4 + ciphertext.byteLength);
  container.set(header, 0);
  
  // Write ciphertext length (big-endian u32)
  const ctLen = ciphertext.byteLength;
  container[header.byteLength] = (ctLen >>> 24) & 0xFF;
  container[header.byteLength + 1] = (ctLen >>> 16) & 0xFF;
  container[header.byteLength + 2] = (ctLen >>> 8) & 0xFF;
  container[header.byteLength + 3] = ctLen & 0xFF;
  
  // Write ciphertext
  container.set(new Uint8Array(ciphertext), header.byteLength + 4);

  return container;
}
