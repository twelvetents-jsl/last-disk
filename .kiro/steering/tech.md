---
inclusion: always
---

# Tech steering — hard rules

- Plain **ES modules**, HTML, CSS. No framework, no bundler, no runtime dependencies. GitHub Pages serves the repository root (`index.html`).
- Node 22 for scripts and tests: `node:test` + **fast-check**. Node 22 has `globalThis.crypto.subtle`, so crypto code is tested in Node with the same API as the browser.
- `src/lib/**` is pure. It takes bytes and returns bytes, with no DOM and no IndexedDB. The only browser APIs it may use are `crypto` and `TextEncoder`/`TextDecoder`.
- `src/ui/**` holds the DOM. `src/store.js` is the only module that touches IndexedDB.
- `viewer/viewer.html` + `viewer/viewer.js` form the **self-opening viewer** embedded in every export. It must stay ≤ **24 KB** unminified (`scripts/check-viewer-size.mjs`), use no external resources, and work from `file://`.

## Disk geometry (single source of truth: `src/lib/geometry.js`)
- Disk 1,474,560 bytes = 2,880 sectors × 512. FAT12 layout: 1 boot sector, 2 FATs × 9 sectors, 14 root-directory sectors (224 entries), then a data area of 2,847 sectors (1,457,664 bytes) with 1 sector per cluster.
- FAT12 directory entries follow the standard: filename (8 bytes), extension (3 bytes), attributes (1 byte), reserved (1 byte), creation timestamp (4 bytes), creation date (2 bytes), last access date (2 bytes), high word of cluster (2 bytes, unused in FAT12), write timestamp (2 bytes), write date (2 bytes), **first cluster (u16 little-endian at offset 26)**, and **file size (u32 little-endian at offset 28)**.
- `LASTDISK.IMG` holds two files: `LASTDISK.HTM` (viewer + base64 container) and `README.TXT` (≤ 512 bytes, plain instructions).
- Budget for user content: `floor((dataArea − readmeClusterBytes − viewerBytes − htmlWrapperBytes) × 3 / 4) − containerOverhead`. It is computed, never hard-coded, and shown in the capacity meter as a breakdown.

## Images
- Compression runs in the UI with `OffscreenCanvas`/`canvas.toBlob('image/jpeg', q)`. The search logic (which scale and quality to try next) is pure in `src/lib/fit.js` and tested with a mock size function.
- Two modes. **Photocopy mode** is the default for document pages: grayscale, long edge ≥ 1,600 px, quality ≥ 0.5. **Photo mode** keeps colour, with long edge ≥ 1,024 px and quality ≥ 0.5. If an item cannot fit above its floor, the app says so. It never silently degrades below it.
- Budget share: when several images are added at once, each gets `(remaining − 32 KB reserve) ÷ number of images being added`. The 32 KB reserve keeps room for notes and the manifest.
- CI: `.github/workflows/verify-image.yml` installs `dosfstools` and `mtools`, builds `test/out/LASTDISK.IMG` from the synthetic demo disk (`node scripts/build-demo-image.mjs`), and runs `fsck.fat -n`, `mdir -i` and `mcopy -i … ::LASTDISK.HTM` with a byte comparison.

## Quality bars
- WCAG 2.2 AA contrast, keyboard operable, `prefers-reduced-motion` honoured, colour never the only signal.
- `npm test` must pass before a task is marked done.
