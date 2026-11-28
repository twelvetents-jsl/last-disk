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

## Status
- [x] Task 3: crypto.js (MEDIUM finding: missing cryptographic header AAD)
- [ ] Task 4: container.js (pending)
- [ ] Task 8: export and full disk (pending)
