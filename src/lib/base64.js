/**
 * src/lib/base64.js — base64 for byte arrays of any size.
 *
 * btoa() needs a binary string, and String.fromCharCode(...bytes) cannot take
 * hundreds of kilobytes at once, so the bytes are encoded in chunks. Each chunk
 * must be a multiple of 3 bytes: otherwise every chunk ends with "=" padding and
 * the joined string has "=" in the middle, which a browser's atob() rejects
 * ("The string to be decoded is not correctly encoded"). 0x6000 = 24,576 = 3 x 8,192.
 */
const CHUNK = 0x6000;

/** @param {Uint8Array} bytes @returns {string} standard base64, padding only at the end */
export function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += btoa(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  }
  return out;
}
