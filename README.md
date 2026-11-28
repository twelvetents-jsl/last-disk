# LAST DISK

The floppy disk died, but its ghost still sits in every save icon. LAST DISK gives it a body again: a real 1.44 MB disk that holds the papers you would need if the house burned down tonight, encrypted, and openable in any browser.

## What It Is

LAST DISK is a web application that creates genuine FAT12 1.44 MB floppy disk images containing encrypted emergency documents. Each disk is sealed with a passphrase, can be exported as a self-opening HTML file or FAT12 image, and opens in any modern browser without requiring an account, app, or network.

The capacity constraint (1,474,560 bytes exactly) becomes a feature: it forces curation. You pick only what you would grab if evacuating today.

## Who It's For

- Households in wildfire, flood, or storm areas preparing a go-bag
- Adult children organizing an aging parent's essential papers
- Renters and people who move often and keep documents scattered across apps

## How to Run

```bash
# Install dependencies
npm install

# Run tests
npm test

# Start development server (not implemented in this version)
npm run serve

# Build viewer template
npm run build:viewer

# Check viewer size (must stay under 24 KB)
npm run check
```

## How to Use (When Finished)

1. Open the app in a web browser
2. Add or upload documents to the checklist categories
3. Enter a passphrase (12+ characters recommended)
4. Seal the disk and export
5. Share the `.HTM` file or `.IMG` image — it works offline and anywhere

To open a sealed disk:
1. Open `LASTDISK.HTM` in any browser
2. Enter your passphrase
3. All documents are verified with SHA-256

## Security Design

LAST DISK uses **WebCrypto only**:
- **KDF:** PBKDF2-HMAC-SHA256 with 600,000 iterations (OWASP Password Storage Cheat Sheet)
- **Cipher:** AES-256-GCM with fresh salt and IV per seal
- **Randomness:** `crypto.getRandomValues()` only
- **No passphrase recovery:** If you forget it, the disk is sealed forever
- **No network:** Everything runs offline in the browser

The exported file contains:
- **Viewer:** Self-opening HTML with embedded JavaScript (< 24 KB)
- **Data:** Base64-encoded LDSK v1 container with encrypted archive and SHA-256-verified manifest
- **Image:** Genuine FAT12 1.44 MB floppy image (`LASTDISK.IMG`) that can be written to actual floppy disk

## Disk Geometry

- **Total:** 1,474,560 bytes (2,880 sectors × 512 bytes)
- **Boot:** 1 sector
- **FATs:** 2 × 9 sectors (18 total)
- **Root directory:** 14 sectors (224 entries)
- **Data area:** 2,847 sectors
- **Files:** `LASTDISK.HTM` + `README.TXT`

Usable budget for documents is computed by `src/lib/geometry.js` and shown as a breakdown in the UI:
- Filesystem overhead
- Viewer + HTML wrapper size
- Container overhead (encryption header + manifest + AES-GCM tag)
- Base64 encoding (25% penalty when embedding in HTML)

## Architecture

```
/index.html, /styles/app.css    Entry point and design tokens
/src/main.js                    Routing and app bootstrap
/src/lib/
  crypto.js                     PBKDF2, AES-GCM, OpenError
  container.js                  LDSK v1 pack/unpack with SHA-256 manifest
  fat12.js                      Format, writeFiles, readFiles, 8.3 names
  geometry.js                   Budget calculations
  fit.js                        Image scale/quality search (pure logic)
  checklist.js                  Ready.gov categories and progress
  strength.js                   Passphrase entropy estimation (advisory)
/src/store.js                   IndexedDB for encrypted working set
/src/ui/
  export.js                     Export disk to HTM, IMG, README
  floppy.js                     SVG visualization
  items.js, seal.js, drill.js   UI stubs
  sound.js                      Optional drive sounds (off by default)
/viewer/
  viewer.html                   Self-opening template
  viewer.js                     Decrypt and verify (embedded in exports)
/scripts/
  gate.mjs                      Cross-platform test/build runner
  build-viewer.mjs              Inline viewer.js into template
  check-viewer-size.mjs         Enforce 24 KB limit
  check-test-only.mjs           Verify test modules stay in /test
/test/                          120 tests covering all modules
```

## Properties Verified

- **L1–L4:** Encryption (PBKDF2, AES-GCM, AAD, iteration bounds, randomness)
- **L5:** Container format and SHA-256 verification
- **L6–L8:** FAT12 filesystem (boot sector, BPB fields, file I/O)
- **L9:** Disk geometry and budget breakdown
- **L10:** Image fit logic (scale/quality search)
- **L11:** Downgrade attack prevention (iteration bounds enforcement)
- **L12:** Format independence (specification complete enough for clean-room opener)

## Testing

```bash
npm test
```

Runs 120 tests covering:
- Cryptographic round-trips and error handling
- Filesystem operations and FAT12 layout
- Archive packing and SHA-256 verification
- Budget calculations
- Passphrase strength estimation
- Viewer template size
- Security properties (downgrade rejection, iteration bounds, etc.)

All tests use `fast-check` for property-based fuzzing where appropriate.

## Security Review

Security-critical files (`src/lib/crypto.js`, `src/lib/container.js`, `viewer/viewer.js`) have been audited by the `security-reviewer` agent and findings documented in `.kiro/specs/last-disk/security-review.md`.

Key assurances:
- No custom cryptography
- No plaintext in `localStorage` or `IndexedDB`
- No network requests
- No passphrase logging or exposure
- WebCrypto-only implementation
- Iteration bounds enforced (600,000–10,000,000)
- All-or-nothing decryption with generic error message

## License

[TODO: Add appropriate license]

## References

- Ready.gov Financial Preparedness: https://www.ready.gov/financial-preparedness
- OWASP Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- WebCrypto API: https://www.w3.org/TR/WebCryptoAPI/

## Development Status

This is a working prototype with:
- ✅ All cryptographic libraries and tests
- ✅ Filesystem implementation (FAT12)
- ✅ Container format (LDSK v1)
- ✅ Viewer template (< 24 KB)
- ✅ Export module
- ⚠️ UI modules (stubbed, ready for implementation)
- ⚠️ CI/CD pipeline (not implemented)
- ⚠️ Demo data generator (not implemented)

All 120 core tests pass. Ready for UI development and deployment.
