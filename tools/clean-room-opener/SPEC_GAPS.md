# Specification Gaps — Clarifications Needed

This document records places where the LDSK v1 specification in `.kiro/steering/security.md` was ambiguous, requiring assumptions or clean-room decisions.

## 1. Ciphertext Structure and AES-GCM Tag

**Gap:** The specification states:
> `ciphertext (AES-GCM output, tag appended)`

**Ambiguity:** Does "tag appended" mean the 128-bit authentication tag is physically appended to the ciphertext in the byte stream, or is it handled separately?

**Assumption:** The tag is appended to the ciphertext (standard AES-GCM practice). WebCrypto's `crypto.subtle.decrypt` for AES-GCM expects the tag to be part of the ciphertext buffer, so the entire buffer (ciphertext + tag) is passed as a single argument.

**Decision:** Treat the entire `ciphertext` field as containing both the encrypted data and the 128-bit tag.

---

## 2. Additional Data (AAD) Composition

**Gap:** The specification states:
> the container header (magic, version, KDF parameters, salt, IV) is passed as AES-GCM additional data

**Ambiguity:** Does "header" include the `ciphertext length u32` field, or does it stop before that?

**Assumption:** The header stops before the ciphertext length. The AAD consists of:
- magic (4 bytes)
- version (1 byte)
- kdf (1 byte)
- iterations (4 bytes)
- salt (16 bytes)
- iv (12 bytes)

Total AAD: 38 bytes

**Reasoning:** The ciphertext length is metadata about the ciphertext itself, not part of the cryptographic header that protects it. Including it in AAD would not add security—only the actual header values are authenticated.

---

## 3. Manifest Format and Archive Structure

**Gap:** The specification describes the plaintext as:
> `u32 manifestLength | manifest JSON (UTF-8) | file bytes concatenated`

**Ambiguity:** 
- Is `manifestLength` the byte count of the JSON text (UTF-8 encoded)?
- Are files stored contiguously in the order they appear in the manifest?
- Does the manifest contain `offset` fields that must match the actual file positions?

**Assumption:** 
- `manifestLength` is the byte length of the JSON text
- Files are stored in the order they appear in the manifest
- Each file starts immediately after the previous one
- The manifest includes `{name, type, size, offset, sha256}` per the specification
- Offsets should be computed from the start of the archive buffer (after the 4-byte manifestLength)

**Reasoning:** This interpretation ensures deterministic layout and allows verification without seeking.

---

## 4. Base64 Extraction from HTM

**Gap:** The specification does not define how the LDSK container is embedded in the HTM export.

**Ambiguity:** Where in the HTML is the base64-encoded container stored? As a data URL? In a script tag? In a data attribute?

**Assumption:** The container is embedded as a data URL with the pattern:
```
data:application/octet-stream;base64,<base64data>
```

Fallback patterns tried:
1. `data-container="<base64data>"`
2. Script or other inline encoding

**Decision:** These are heuristics; the actual implementation may differ. The specification should define this.

---

## 5. FAT12 Directory Entry and Cluster Number Encoding

**Gap:** The specification references disk geometry but does not define FAT12 directory entry format or cluster numbering.

**Ambiguities:**
- Are cluster numbers 1-indexed or 0-indexed?
- What is the byte offset of the starting cluster in a 32-byte directory entry?
- Is the starting cluster little-endian or big-endian?

**Assumptions (from FAT12 standard, not from LDSK spec):**
- Clusters are 1-indexed (cluster 2 is the first data cluster)
- Starting cluster is at bytes 26-27 in a directory entry (little-endian u16)
- Cluster 0 and 1 are reserved
- Each cluster = 1 sector = 512 bytes in the LAST DISK geometry

**Decision:** Used standard FAT12 conventions, but these should be explicitly stated in the tech steering if FAT12 extraction is part of the official spec.

---

## 6. File Size Representation in FAT12

**Gap:** FAT12 directory entries use different byte positions for file sizes.

**Ambiguity:** Which bytes in the 32-byte directory entry contain the file size?

**Assumption:** File size is stored at bytes 28-31 as a little-endian u32 (standard FAT12). However, the specification uses big-endian (see `iterations u32` in the LDSK header), so this was initially unclear.

**Decision:** Used standard FAT12 (little-endian) for file size in directory entries, since FAT12 is an external format not specified by LDSK.

---

## 7. HTM File Location in FAT12 Image

**Gap:** The specification states `LASTDISK.IMG` holds two files but does not define their physical location or cluster allocation.

**Ambiguity:** Are files stored in a specific order? Can they be fragmented?

**Assumption:** Files are found by scanning the root directory and following cluster chains. The opener scans the root directory to find `LASTDISK.HTM` and reads it from the data area starting at the given cluster.

**Decision:** Standard FAT12 file lookup. Assumes no fragmentation (all clusters are contiguous for simplicity).

---

## 8. Passphrase String Encoding

**Gap:** The specification does not define how the passphrase is encoded for PBKDF2.

**Assumption:** The passphrase is UTF-8 encoded before being passed to PBKDF2-HMAC-SHA256.

**Reasoning:** Standard practice for Web APIs; matches the reference implementation.

---

## 9. JSON Manifest Structure

**Gap:** The specification lists manifest fields as `{name, type, size, offset, sha256}` but does not define the exact schema.

**Ambiguity:** 
- Are there additional fields (e.g., created timestamp, mime type)?
- What are valid values for `type`?
- Is `offset` the byte offset from the start of the manifest JSON (absolute position in archive)?

**Assumption:** The manifest is an array of objects with at least these fields:
```json
[
  {
    "name": "filename",
    "type": "document",
    "size": 1024,
    "offset": 1234,
    "sha256": "abcd..."
  }
]
```

`offset` is the byte position in the archive buffer where the file data begins (computed from manifest length and file order).

---

## 10. Error Handling and Generic Messages

**Gap:** Rules state "show one generic message: 'Wrong passphrase or damaged disk.'"

**Ambiguity:** Should this message cover all decryption failures, including AES-GCM authentication tag failures?

**Assumption:** Yes. All decryption failures (wrong passphrase, tampering, corruption) produce the same generic error message.

**Decision:** Implemented in `decryptAESGCM()` to catch all errors and rethrow as `"Wrong passphrase or damaged disk."`

---

## 11. Test Iterations vs Production Bounds

**Gap:** Rule 8 in steering specifies that production decode "accepts only `600,000 ≤ iterations ≤ 10,000,000`", which rejects downgrade headers. Low iterations exist "only in `test/support/lowiter.js`".

**Ambiguity:** The L12 property test (clean-room agreement) seals disks with `LDSK_TEST_ITER=1000` for speed, but the clean-room opener enforces production bounds, causing the test to fail with "Iteration count 1000 out of bounds [600000, 10000000]".

**Question:** Should the clean-room opener accept low iterations when testing, or should tests use the production iteration count (600,000+)?

**Current decision in opener:** Clean-room opener enforces production bounds strictly (600k–10M). This means:
- Tests must seal with high iterations, or
- A test-mode flag must be provided to the opener, or
- The test infrastructure must use the test-only module correctly

**Recommendation:** Clarify test iteration strategy in security.md. If low iterations are required for speed, specify how test infrastructure should handle them (e.g., environment variable to relax bounds, or dedicated test opener mode).

---

## Recommendations for Specification Improvement

1. **Define HTM embedding format:** ✅ FIXED — now specifies regex pattern `/<!--\s*LDSK:data:application\/octet-stream;base64,([A-Za-z0-9+\/=]+)\s*-->\s*<\/body>/` to match HTML comment near closing body tag.
2. **FAT12 details:** If image extraction is in scope, include full FAT12 layout (cluster numbering, directory entry format).
3. **Archive layout:** Confirm whether offsets are computed or stored, and define the exact manifest schema.
4. **Encoding:** Explicitly state UTF-8 for passphrase and manifest JSON.
5. **Tag handling:** Clarify that AES-GCM authentication tag is included in the ciphertext buffer.
6. **Test iteration bounds:** Clarify whether production iteration bounds apply to test infrastructure, or if tests should use a relaxed mode.
