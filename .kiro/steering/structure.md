---
inclusion: always
---

# Structure steering

```
/index.html, /styles/app.css         the floppy UI
/src/main.js                         boot, routing (#disk #checklist #seal #export #drill)
/src/store.js                        IndexedDB (encrypted working set)
/src/lib/geometry.js                 disk geometry, budget breakdown
/src/lib/crypto.js                   deriveKey, seal, open (WebCrypto)
/src/lib/container.js                LDSK v1 encode/decode, archive pack/unpack, sha256
/src/lib/fat12.js                    format, writeFiles, readFiles, 8.3 names
/src/lib/fit.js                      scale/quality search plan (pure)
/src/lib/checklist.js                Ready.gov-style categories and items (data + progress)
/src/lib/strength.js                 passphrase entropy estimate (advisory)
/src/ui/floppy.js                    SVG floppy: shutter, label, write-protect tab, capacity ring
/src/ui/items.js                     add/capture/import items, fit-to-disk, list
/src/ui/seal.js                      passphrase, strength, seal/unseal
/src/ui/export.js                    HTML + IMG export, README.TXT text
/src/ui/drill.js                     re-open an exported file and verify every item
/src/ui/sound.js                     optional synthesized drive seek/click (off by default)
/viewer/viewer.html, /viewer/viewer.js   self-opening viewer template
/scripts/build-viewer.mjs            inline viewer.js into viewer.html → src/generated/viewer-template.js
/scripts/check-viewer-size.mjs
/test/*.test.js
```
Commits: `task N: <title>`.
