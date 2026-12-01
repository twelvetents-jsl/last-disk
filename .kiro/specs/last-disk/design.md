# Design Document — LAST DISK

## Flow
```
items (UI) ─▶ fit.js plan ─▶ canvas encode ─▶ working set (IndexedDB, encrypted with session key)
     seal ─▶ container.pack(manifest + bytes) ─▶ crypto.seal(PBKDF2 → AES-GCM, header as AAD) ─▶ LDSK bytes
   export ─▶ base64 ─▶ viewer template ─▶ LASTDISK.HTM ─▶ fat12.writeFiles([HTM, README]) ─▶ LASTDISK.IMG
    drill ─▶ (IMG ? fat12.readFiles : HTM) ─▶ extract base64 ─▶ crypto.open ─▶ container.unpack ─▶ sha256 verify
```

## Modules
- `geometry.js`: `DISK = { bytes: 1474560, sector: 512, sectors: 2880, reserved: 1, fats: 2, fatSectors: 9, rootEntries: 224, rootSectors: 14, dataStart: 33, dataSectors: 2847 }` and `budget({viewerBytes, wrapperBytes, readmeBytes}) → { contentBytes, breakdown[] }`.
- `crypto.js`: `deriveKey(passphrase, salt, iterations)`, `seal(plainBytes, passphrase) → LDSK bytes`, `open(ldskBytes, passphrase) → plainBytes | throws OpenError`. The header bytes are the AES-GCM additional data.
- `container.js`: `pack(items) → bytes`, `unpack(bytes) → items` (verifies sha256), `encodeLdsk/decodeLdsk` header helpers, `sha256(bytes)`.
- `fat12.js`: `format() → Uint8Array(1474560)` with a BPB (OEM `LASTDISK`, media 0xF0, 18 sectors/track, 2 heads, volume label `LAST DISK  `). Also `writeFiles(img, [{name, bytes, date}])` (8.3 names, root directory entries, FAT12 12-bit chains, both FAT copies identical), `readFiles(img) → [{name, bytes}]` and `to83(name)`.
- `fit.js`: `plan(original {w, h, bytes}, targetBytes, sizeOf(scale, q) → bytes) → {scale, q, bytes} | {fail, minBytes}`. It searches scales [1, 0.8, 0.64, 0.5…] down to the floor, and quality [0.92…0.5] by binary search per scale. It returns the largest scale that fits, and the highest quality at that scale.
- `checklist.js`: categories, 15 essentials, progress.
- `strength.js`: `estimate(pass) → { bits, label }`, using length × log2(pool) with a penalty for repeats and a bonus for four or more words.

## Viewer
`viewer.html` holds the label JSON in a `<script type="application/json" id="label">` and an inline `viewer.js`; the export appends the base64 container as an HTML comment just before `</body>` (`<!-- LDSK:data:application/octet-stream;base64,… -->`, see security.md "HTM embedding"; this replaced an earlier `<script id="ldsk">` element). The viewer reads the label JSON, prompts for the passphrase, derives the key, decrypts, verifies hashes and renders. It uses no external resources, and the CSP meta is `default-src 'none'; img-src blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'`.

## Floppy UI
An SVG 3.5" disk with a slate-blue body (`#2b3a55`), an aluminium shutter (`#c9ccd1`) and a cream label (`#f3ead2`) in handwritten-style system fonts. The write-protect tab is a sliding square in the corner, with the text "PROTECTED" shown as text as well as by position. The capacity ring around the hub shows 2,880 sector ticks. Used sectors light up in the order they would be written.

## Correctness properties (fast-check)
- **L1 Seal round-trip.** For random bytes (0–200 KB) and passphrases, `open(seal(x,p),p) = x`. Tests use `test/support/lowiter.js` (1,000 iterations through the internal `sealWith`). Production `seal` always uses 600,000, and production `open` rejects headers outside [600,000, 10,000,000].
- **L2 Wrong passphrase.** For `p ≠ q`, `open(seal(x,p),q)` throws `OpenError` and returns nothing.
- **L3 Tamper.** Flipping any single byte of an LDSK blob (header or body) makes `open` throw.
- **L4 Fresh randomness.** Two seals of the same input never share a salt or an IV.
- **L5 Container round-trip.** `unpack(pack(items))` deep-equals `items` (names, types, bytes), and a corrupted file byte fails sha256 verification.
- **L6 FAT12 round-trip.** For any set of ≤ 10 files with valid 8.3 names whose total size fits, `readFiles(writeFiles(format(), files))` returns the files byte-identical, and the image length is exactly 1,474,560.
- **L7 FAT copies.** After any write, FAT #1 = FAT #2. Every cluster chain ends with an EOC mark, and no cluster is in two chains.
- **L8 8.3 names.** `to83` output matches `^[A-Z0-9_~-]{1,8}(\.[A-Z0-9]{1,3})?$` and is unique within a directory (numeric tails `~1`, `~2`).
- **L9 Budget.** `budget().contentBytes ≥ 0`, and the full export of any accepted item set is ≤ 1,474,560 bytes (IMG) with `LASTDISK.HTM` ≤ the data area.
- **L10 Fit plan.** For any monotonic mock `sizeOf`, the returned plan fits the target, honours the floor of its mode (photocopy 1,600 px, photo 1,024 px), and no larger scale (or higher quality at that scale) also fits.
- **L11 Downgrade rejected.** A header with iterations < 600,000 or > 10,000,000 makes production `open` throw before key derivation.
- **L12 Clean-room agreement.** For random archives sealed by the app, the clean-room opener returns the same manifest and bytes as `container.unpack(crypto.open(…))`.
- **L13 Locked reload.** After a simulated reload (new module instance), no API returns plaintext until `unlock(passphrase)` succeeds.
