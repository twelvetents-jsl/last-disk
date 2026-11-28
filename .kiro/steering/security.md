---
inclusion: always
---

# Security steering — non-negotiable

## Primitives (WebCrypto `crypto.subtle` only)
- **KDF:** PBKDF2-HMAC-SHA256 with **600,000 iterations**, as the OWASP Password Storage Cheat Sheet recommends. The salt is 16 random bytes per seal.
- **Cipher:** AES-GCM with a 256-bit key and a 96-bit (12-byte) random IV per encryption. The tag is 128 bits. **Never reuse an IV with the same key**, so every seal draws a new salt and a new IV.
- **Randomness:** `crypto.getRandomValues` only. Never `Math.random` for anything security-related.
- **Associated data:** the container header (magic, version, KDF parameters, salt, IV) is passed as AES-GCM additional data. Tampering with any header byte must make decryption fail.

## Rules
1. No custom cryptography, no third-party crypto libraries, no ECB/CBC, no hand-rolled HMACs.
2. Decryption failure is all-or-nothing. Never render partial plaintext, and show one generic message: "Wrong passphrase or damaged disk."
3. **Key lifecycle (decided):** the passphrase is chosen when a disk is created ("insert a new disk"). The derived AES key is held in memory only, as a non-extractable `CryptoKey`, and is never stored. The working set lives in IndexedDB only as LDSK-encrypted records under that key. Reloading the page shows the disk as "inserted, locked" until the passphrase is typed again. Plaintext never touches `localStorage` or IndexedDB. "Format" deletes the IndexedDB store.
4. The passphrase is never stored or logged and never placed in a URL. Clear the input after use.
5. No network requests at all. The app and the viewer must work with the network disabled.
6. The strength meter is advisory. It estimates entropy from length and character classes, and it nudges toward four or more random words. It never blocks a passphrase of 12 characters or more.
7. Say plainly in the UI: "There is no recovery. If you forget the passphrase, the disk cannot be opened by anyone, including us."

8. **Iteration bounds.** Production decode accepts only `600,000 ≤ iterations ≤ 10,000,000`, which rejects downgrade headers. Low iterations exist only in `test/support/lowiter.js`. That module calls the internal `sealWith(params)` with `{iterations: 1000}` and is never imported by `src/`, `viewer/` or `index.html` (`scripts/check-test-only.mjs` greps for it). There are no environment-variable switches in shipped code.
9. **Format independence.** The container and archive layout below are the public specification. A clean-room opener in `tools/clean-room-opener/` is written by the `archivist` agent from this file alone, without reading `src/` or `viewer/`. A test opens app-sealed disks with it. If it fails, the specification is incomplete and is fixed here first.

## Container format `LDSK` v1 (big-endian)
```
magic "LDSK" (4) | version u8 = 1 | kdf u8 = 1 (PBKDF2-SHA256) | iterations u32 | salt (16) | iv (12)
| ciphertext length u32 | ciphertext (AES-GCM output, tag appended)
```
The plaintext is a packed archive: `u32 manifestLength | manifest JSON (UTF-8) | file bytes concatenated`. The manifest lists `{name, type, size, offset, sha256}` for each item. After decryption, the viewer verifies each SHA-256 and refuses mismatches.

## HTM embedding
The base64-encoded LDSK container is embedded in the HTM export as a data URL in an HTML comment immediately before the closing `</body>` tag:
```html
<!-- LDSK:data:application/octet-stream;base64,<base64-encoded container> -->
</body>
```
Decoders extract the container by searching from the end of the document backwards, using the regex pattern: `/<!--\s*LDSK:data:application\/octet-stream;base64,([A-Za-z0-9+\/=]+)\s*-->\s*<\/body>/`. This pattern matches the HTML comment in context with the closing body tag to avoid false matches with placeholder text in the template.

## Review
The `security-reviewer` agent audits `src/lib/crypto.js`, `src/lib/container.js` and `viewer/viewer.js` against this file after every change to them, and writes findings to `.kiro/specs/last-disk/security-review.md`.
