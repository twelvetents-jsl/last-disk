# LAST DISK

The floppy disk died, but its ghost still sits in every save icon. LAST DISK gives it a body again: a real 1.44 MB disk that holds the papers you would need if the house burned down tonight, encrypted, and openable in any modern browser.

Live: https://twelvetents-jsl.github.io/last-disk/?demo=1 (a sealed sample disk; its demo-only passphrase, `demo`, is shown on the screen).

## What it is

A web app that packs the documents you would grab in a fire or a flood into one encrypted disk that is never larger than a 3.5-inch high-density floppy: 1,474,560 bytes, 2,880 sectors. It exports two files:

- `LASTDISK.HTM`: one self-contained page that opens offline and asks for the passphrase.
- `LASTDISK.IMG`: a genuine FAT12 floppy image holding that page and a plain `README.TXT`.

The size limit is the point: it makes you keep only the essentials, and a file that small fits in four places at once (email, a relative's phone, a USB key in the go-bag, a cloud drive).

## Using it

1. **Insert a disk:** write the family name on the label and choose a passphrase (four or more random words are suggested).
2. **Checklist:** fifteen essentials from Ready.gov's financial-preparedness list in four groups, plus two groups of our own (a household plan and a property inventory), labelled as our suggestions. An import ticks the next essential in its group.
3. **Add items:** pages go in as greyscale photocopies (long edge ≥ 1,600 px) or colour photos (≥ 1,024 px). Each import shows its size before and after fitting; anything that does not fit is refused with the space it would need.
4. **Seal:** the write-protect tab closes and the disk is encrypted. There is no recovery.
5. **Export:** download `LASTDISK.HTM` and `LASTDISK.IMG`, and note where each copy is kept.
6. **Drill:** once a year, open an exported copy the way a stranger would; every item's SHA-256 is checked and the drill date goes on the label.
7. **Format:** a typed confirmation wipes the working copy on this device. Exported files are not touched.
8. **Open a disk:** if a phone preview will not run the exported page, this page opens an `.HTM` or `.IMG` offline in the browser.

## Security design

From `.kiro/steering/security.md`, which every Kiro session loaded:

- **Cipher:** AES-GCM-256 through WebCrypto; the container header is the additional authenticated data, so changing any header byte makes the disk refuse to open.
- **Key:** PBKDF2-HMAC-SHA256 at 600,000 iterations (OWASP Password Storage Cheat Sheet); counts outside 600,000–10,000,000 are rejected before key derivation.
- **Randomness:** a fresh 16-byte salt and 12-byte IV for every seal, from `crypto.getRandomValues()`.
- **No recovery, no network, no accounts.** The working copy in IndexedDB is encrypted the same way as the export.

## Disk geometry

- 1,474,560 bytes = 2,880 sectors × 512 bytes; 80 tracks, 2 sides, 18 sectors per track
- boot sector 1, two FATs of 9 sectors, root directory 14 sectors (224 entries), data area 2,847 sectors
- the ⓘ button on the disk shows the budget: filesystem, viewer, encoding overhead and what is left for documents

## Run and test

```bash
npm install
npm test               # 175 tests (node:test), 13 of them fast-check properties
npm run check          # the offline viewer stays under 24 KB (now 11.6 KB)
npm run build:viewer   # rebuild the viewer template after editing viewer/
node scripts/build-demo-image.mjs test/out/LASTDISK.IMG   # sample disk through the app's export path
```

Serve the repository root with any static file server and open `index.html` (`?demo=1` loads the sample disk).

The GitHub Actions workflow `verify-image.yml` builds the sample image and checks it with tools we did not write: `fsck.fat -n`, `mdir`, `mcopy`, then `cmp` against the files the builder wrote, and it opens the copied page with the clean-room opener in `tools/clean-room-opener/` (every item's SHA-256 verified).

## Properties

The design (`.kiro/specs/last-disk/design.md`) names thirteen properties. L1–L8 run as fast-check properties: the crypto properties L1–L4 (seal round-trip and how opening fails), L5 container round-trip, L6 FAT12 round-trip (files read back byte-identical through the FAT chain, image exactly 1,474,560 bytes), L7 FAT copies and cluster chains, L8 8.3 names. L9–L13 (budget, fit plan, downgrade rejected, clean-room agreement, locked reload) are example tests.

## Repository

```
.kiro/                 steering (security.md is the format), spec, agents, hooks, gate log
index.html, styles/    entry point
src/lib/               crypto, container, fat12, geometry, fit, checklist, strength, base64, htm-container
src/ui/                floppy (disk screen), checklist-ui, items, seal, export, drill, open-disk, demo, sound
src/store.js           encrypted working copy in IndexedDB
viewer/                the self-opening page embedded in every export
tools/clean-room-opener/   a second opener written from security.md alone, and SPEC_GAPS.md
scripts/               gate, viewer build and size check, demo image
test/                  175 tests
```

## Tested browsers

Microsoft Edge (Chromium) on Windows. Other browsers have not been tested yet. The `.IMG` passes `fsck.fat` and mtools but has not been written to a physical floppy.

## References

- Ready.gov, Financial Preparedness: https://www.ready.gov/financial-preparedness
- Ready.gov, Build a Kit: https://www.ready.gov/kit
- OWASP Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html

## License

MIT (see `LICENSE`).
