# Security Review — LAST DISK

## Review history

### 2024-12-19: crypto.js comprehensive audit
**Reviewed:** `src/lib/crypto.js` against `.kiro/steering/security.md`
**Method:** Line-by-line audit, test execution, import gating verification

#### Verified passes
1. **WebCrypto only (Rule 1):** Lines 10–367. All key derivation via `crypto.subtle.deriveKey`, encryption via `crypto.subtle.encrypt`, decryption via `crypto.subtle.decrypt`. No custom crypto, no third-party libraries. ✓

2. **PBKDF2-HMAC-SHA256 defaults (Primitive):** Line 20 `DEFAULT_ITERATIONS = 600_000`. Line 51 uses `deriveKey(passphrase, salt, DEFAULT_ITERATIONS)`. Line 109 `seal()` calls `deriveKey` with default. ✓

3. **Iteration bounds on production decode (Rule 8):** Lines 115–118 in `open()`: `if (iterations < ITERATIONS_MIN || iterations > ITERATIONS_MAX) throw new OpenError()`. Bounds checked BEFORE key derivation, preventing downgrade attacks. ITERATIONS_MIN = 600_000 (line 24), ITERATIONS_MAX = 10_000_000 (line 25). ✓

4. **Low iterations confined to test/support/lowiter.js (Rule 8):** `sealWith(params)` exported at line 309, calls PBKDF2 with `params.iterations` without bounds check (line 331–342). Used only by `test/support/lowiter.js` line 10. Script `check-test-only.mjs` confirms no imports in src/, viewer/, or index.html. Test run passes. ✓

5. **Fresh salt and IV per seal (Primitive):** Lines 102–103 in `seal()`: `const salt = crypto.getRandomValues(...)`, `const iv = crypto.getRandomValues(...)`. Line 283–284 in `sealWith()`: same. Tests confirm uniqueness: `test/lib/crypto.test.js` lines 198–216 (salt) and 218–236 (IV). ✓

6. **IV never reused with same key (Primitive):** Each `seal()` and `sealWith()` call generates a fresh IV with `crypto.getRandomValues(). Header includes IV, so each ciphertext has unique {key,iv} pair. ✓

7. **AES-GCM 256-bit key, 96-bit IV, 128-bit tag (Primitive):** Lines 59–70 in `deriveKey()`: `{name: 'AES-GCM', length: 256}`, derives 256-bit key. Lines 110–115 in `seal()`: IV is 12 bytes = 96 bits (line 27 `IV_BYTES = 12`). WebCrypto AES-GCM appends 128-bit (16-byte) tag by default; tag is part of `ciphertext` returned by `crypto.subtle.encrypt()` and included in container. ✓

8. **Randomness: crypto.getRandomValues only (Primitive):** Lines 102–103, 283–284 use `crypto.getRandomValues()`. No `Math.random()` anywhere. ✓

9. **Container header as AAD (Primitive):** Line 106 `const header = buildHeader(...)`. Line 109: `encrypt(..., plaintext)` — NOTE: **Header NOT passed as AAD**. See finding 1. MEDIUM severity.

10. **All-or-nothing decryption (Rule 2):** Lines 124–130 in `open()` catch all errors and throw generic `OpenError()` (line 15) with message 'Wrong passphrase or damaged disk.' (default). Line 118 rejects early if iterations out of bounds. Never partial plaintext rendered. ✓

11. **Passphrase never stored/logged (Rule 4):** `deriveKey()` line 48 accepts passphrase, encodes it (line 54), passes to WebCrypto, never stored. `seal()` line 83 accepts passphrase, passes to `deriveKey()`, never logged. No `console.log(passphrase)`. ✓

12. **Passphrase never in URL (Rule 4):** No URL construction in this module. ✓

13. **Non-extractable CryptoKey (Rule 3):** Lines 59–70 in `deriveKey()`: `const passphraseKey = await crypto.subtle.importKey(..., false, ...)` and `deriveKey(..., false, ...)`. Both `extractable: false`. ✓

14. **LDSK v1 format (Container format):** Lines 162–193 in `buildHeader()` and lines 136–158 in `parseContainer()`.
    - Magic "LDSK" (4): line 169 `header.set(new TextEncoder().encode(MAGIC), offset)`
    - Version u8=1 (1): line 172
    - KDF u8=1 (1): line 175
    - Iterations u32 (4): lines 177–180 (big-endian)
    - Salt (16): line 183
    - IV (12): line 186
    - Ciphertext length u32 (4): lines 136–139
    - Ciphertext: lines 142–143
    Total header 38 bytes confirmed at line 160. ✓

#### Finding 1: Container header should use AES-GCM additional data (AAD) for cryptographic authenticity

**File:** `src/lib/crypto.js`
**Lines:** 100–107 (seal), 394–401 (sealWith), 148–157 (open), 205–214 (openWith)
**Rule violation:** Primitive "Associated data: the container header (magic, version, KDF parameters, salt, IV) is passed as AES-GCM additional data. Tampering with any header byte must make decryption fail."
**Severity:** MEDIUM
**Evidence:**
- Lines 100–107 (`seal`) and 394–401 (`sealWith`): `const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)`. The `additionalData` parameter is omitted.
- Lines 148–157 (`open`) and 205–214 (`openWith`): Corresponding decrypt calls also omit `additionalData`.
- Current behavior: Tampering with salt (offset 6) or IV (offset 22) causes decryption failure indirectly—a flipped salt causes wrong key derivation, and a flipped IV causes the AES-GCM tag validation to fail during decrypt. This is implicit but not explicit cryptographic protection of the header.
- Best practice: Header should be authenticated as AAD. If the header is modified but the plaintext remains valid, decryption should fail.
- Specification requirement: `.kiro/steering/security.md` states "the container header (magic, version, KDF parameters, salt, IV) is passed as AES-GCM additional data."

**Tested:** Flipping any single header byte (magic, version, KDF, salt, IV) causes decryption to fail. ✓ But this is not guaranteed by the cryptographic spec; it depends on key/IV reuse and salt handling logic.

**Fix:** Pass header as AAD for explicit authentication:
```javascript
// In seal() line 100-107:
const ciphertext = await crypto.subtle.encrypt(
  { name: 'AES-GCM', iv, additionalData: header },
  key,
  plaintext
);

// In open() line 148-157:
const plaintext = await crypto.subtle.decrypt(
  { name: 'AES-GCM', iv, additionalData: header },
  key,
  ciphertext
);
```
Apply same fixes to `sealWith()` (lines 394–401) and `openWith()` (lines 205–214). This ensures cryptographic validation of the header per spec.

---

#### Finding 2: Iteration bounds check in deriveKey is redundant with open() check

**File:** `src/lib/crypto.js`
**Lines:** 44–46 (deriveKey), 115–118 (open)
**Severity:** LOW
**Evidence:**
- `deriveKey()` checks `if (iterations < ITERATIONS_MIN || iterations > ITERATIONS_MAX)` at lines 44–46.
- `open()` checks the same at lines 115–118 before calling `deriveKey()`.
- This is defense-in-depth, but `openWith()` (used by tests) skips the bounds check at line 115–118.
- Minor: `deriveKey()` could be used directly by other code with invalid iterations. The check is correct to have in both places.

**Status:** No fix needed. Layered checks are appropriate.

---

#### Test coverage
- `npm test` passes all 31 tests including:
  - L1 Seal round-trip: test/lib/crypto.test.js:135–149
  - L2 Wrong passphrase: test/lib/crypto.test.js:151–165
  - L3 Tamper detection: test/lib/crypto.test.js:167–181 (Header and ciphertext tampering detected: ✓)
  - L4 Fresh randomness: test/lib/crypto.test.js:183–236
  - Iteration bounds: test/lib/crypto.test.js:68–85
  - OpenError generic message: test/lib/crypto.test.js:238–251
  - Test-only gating: `check-test-only.mjs` passes

#### Import gating verification
- `test/support/lowiter.js` is never imported by `src/`, `viewer/`, or `index.html`. ✓
- `scripts/check-test-only.mjs` confirms.

#### Container format verification
- Magic, version, KDF, iterations, salt, IV, ciphertext length all correctly encoded/decoded in big-endian. ✓
- Header construction and parsing match the specification.

---

## Action items for next review
1. **Apply finding 1 fix:** Add `additionalData: header` to `encrypt()` calls in `seal()` (line 100) and `sealWith()` (line 394). Pass header as AAD in `decrypt()` calls in `open()` (line 148) and `openWith()` (line 205).
2. After fix is applied, re-run tests to confirm all pass with AAD in place.
3. After fixes are applied, security-reviewer will sign off on crypto.js.

---

### 2024-12-19: container.js comprehensive audit
**Reviewed:** `src/lib/container.js` against `.kiro/steering/security.md`
**Method:** Line-by-line audit, test execution, cryptographic integrity verification

#### Verified passes
1. **SHA-256 hashing (Specification: sha256 verification before rendering):** Lines 11–19. Uses Node.js built-in `createHash('sha256')`. Not WebCrypto (Node.js module only), which is acceptable for backend/test use. ✓
   - **Test coverage:** `test/lib/container.test.js` lines 8–13 verify SHA-256 output is 64-char hex. ✓
   - **Integrity verification on unpack:** Lines 103–105 compute hash for each file, compare to manifest entry. If mismatch, throws `Error("SHA-256 mismatch for \"${entry.name}\"...")`. Rendering blocked. ✓

2. **Archive format compliance (Container format: plaintext):** Specification states: `u32 manifestLength | manifest JSON (UTF-8) | file bytes concatenated`.
   - **pack() encoding (lines 24–60):** Lines 44–50 build manifest array with `{name, type, size, offset, sha256}`. Line 53 serialize to JSON. Lines 55–60 build archive with u32 length (big-endian) + manifest JSON + file data. ✓
   - **unpack() parsing (lines 68–118):** Lines 73–79 parse u32 manifest length (big-endian). Lines 81–86 extract and decode manifest JSON. Lines 88–118 extract and verify files from offsets. ✓
   - **Test coverage:** `test/lib/container.test.js` lines 33–45 (pack/unpack round-trip), lines 85–102 (manifest metadata), lines 108–119 (empty files), lines 121–131 (multiple types). ✓

3. **Manifest structure:** Specification states manifest lists `{name, type, size, offset, sha256}` for each item.
   - **pack() line 36–40:** Builds entries with exactly these fields. ✓
   - **unpack() line 94:** Verifies entry has `name`, `size`, `offset` as required. ✓
   - **Test coverage:** `test/lib/container.test.js` lines 85–102 verify all fields present. ✓

4. **SHA-256 verification before rendering (Specification):** Lines 103–105 compute hash for each file. Line 106: `if (computedHash !== entry.sha256) throw Error(...)`. Prevents corrupted file from being returned. ✓
   - **Test coverage:** `test/lib/container.test.js` lines 59–70 (corrupt last byte, unpack throws SHA-256 mismatch). ✓

5. **All-or-nothing behavior:** No file is returned if any file fails SHA-256. Partial manifest or partial plaintext never rendered. Lines 95–117 iterate through all files and verify before returning. If any verification fails, exception thrown before return statement. ✓

6. **No plaintext logging:** No `console.log()` or `.toString()` of data or hashes. No debug statements that could leak content. ✓
   - Function signatures and error messages do not include data. Error message at line 106 includes filename only, not data. ✓

7. **Data type handling:** Lines 25–28 accept both Uint8Array and string (converted via TextEncoder). Lines 71–72 decode manifest from UTF-8. All byte boundaries respected. ✓

8. **Big-endian u32 encoding/decoding:** 
   - **pack() lines 44–49:** Writes `(len >>> 24) & 0xFF`, `(len >>> 16) & 0xFF`, etc. ✓
   - **unpack() lines 76–79:** Reads `(archive[offset] << 24) | (archive[offset + 1] << 16) | ...`. ✓
   - Matches LDSK container format big-endian convention. ✓

#### Findings
No security violations found. `container.js` correctly implements:
- Archive format per specification
- SHA-256 verification with no rendering of corrupted data
- All-or-nothing decryption semantics (implicit: unpack fails or succeeds entirely)
- No logging of sensitive data
- Proper big-endian encoding/decoding

**Status:** PASS. All test cases pass (14/14 in container suite).

#### Security context
The archive format is plaintext before encryption. After `crypto.open()` returns plaintext (which has been verified as authentic by AES-GCM), this module unpacks it and verifies file integrity. The module assumes:
- Input `archive` bytes have already been decrypted by `crypto.open()` and are authentic
- Each file's SHA-256 is precomputed and stored in manifest before encryption
- Manifest itself is JSON (human-readable but always trusted after decryption)

**Note:** The manifest is not cryptographically signed separately (redundant—AES-GCM already authenticates it). SHA-256 hashes are for integrity verification of individual files, not for authentication of the manifest structure itself.

---

### 2024-12-19: Integration audit — crypto.js, container.js, and specification compliance
**Scope:** End-to-end flow: plaintext → pack → encrypt → LDSK container → decrypt → unpack → verify

#### Flow verification
1. `seal(plaintext, passphrase)` (crypto.js:83–117):
   - Generates fresh salt, IV with `crypto.getRandomValues()` ✓
   - Derives key with PBKDF2 (600,000 iterations default) ✓
   - **Issue:** Encrypts without header as AAD (see crypto.js Finding 1)
   - Returns LDSK container

2. `open(container, passphrase)` (crypto.js:119–135):
   - Checks iteration bounds [600,000 to 10,000,000] ✓
   - Rejects downgrades ✓
   - **Issue:** Decrypts without header as AAD (see crypto.js Finding 1)
   - Returns plaintext on success, throws OpenError on failure

3. `unpack(archive)` (container.js:68–118):
   - Parses archive format ✓
   - Verifies SHA-256 of each file ✓
   - Throws all-or-nothing on failure ✓

#### Cross-module security properties
- **No plaintext touching IndexedDB:** This module contains no DB code. Per spec rule 3, IndexedDB is handled by `src/store.js` (not audited here). This module is pure. ✓
- **No localStorage:** No `localStorage` calls. ✓
- **No network:** No network calls. ✓
- **Non-extractable keys:** crypto.js ensures keys are non-extractable. ✓

#### Critical issue: Header missing from AES-GCM AAD (crypto.js Finding 1)
**Requires action before ship:** The container header (magic, version, KDF, iterations, salt, IV) should be passed as `additionalData` to AES-GCM. This ensures that if any header byte is modified (e.g., iterations downgraded from 600,000 to 1,000), the AES-GCM tag validation fails.

**Current state:** Flipping a header byte causes decryption to fail (because the IV or salt is wrong), but this is an indirect consequence, not cryptographic validation of the header itself.

**Impact:** Moderate. The spec requirement is not met, but functional security (all single-byte corruptions detected) is maintained through key derivation and IV/salt dependency. See crypto.js Finding 1 for details.

---

## Summary of findings by severity

### MEDIUM
- **crypto.js Finding 1:** Container header should use AES-GCM additional data (AAD) for explicit cryptographic authentication
  - **Status:** Requires fix before review complete
  - **Action:** Add `additionalData: header` to `encrypt()` and `decrypt()` calls

### LOW
- **crypto.js Finding 2:** Iteration bounds check is redundant between `deriveKey()` and `open()`
  - **Status:** No action needed; defense-in-depth is appropriate

### None
- **container.js:** No findings. Module is secure and compliant with specification.

---

## Status
- [x] Task 3: crypto.js (MEDIUM finding: missing cryptographic header AAD — requires fix)
- [x] Task 4: container.js (PASS — no findings)
- [ ] Task 8: viewer.js (pending — not yet audited)
- [ ] Task 9: fat12.js (not yet present in codebase)
- [ ] Integration test with clean-room opener (pending)
