---
inclusion: always
---

# LAST DISK — product steering

## One line
The floppy disk died, but its ghost still sits in every save icon. LAST DISK gives it a body again: a real 1.44 MB disk that holds the papers you would need if the house burned down tonight, encrypted, and openable in any browser.

## Category: Resurrection
The dead technology is the **3.5-inch high-density floppy disk**: 80 tracks × 2 sides × 18 sectors × 512 bytes = **1,474,560 bytes**. We bring back its real constraints and rituals:
- the **capacity** becomes a curation rule: only what you would grab, not everything you own;
- the **label** becomes the cover sheet ("LAST DISK — Kim family — sealed 2026-12-01");
- the **write-protect tab** becomes the seal: once sealed, the disk is read-only until unsealed with the passphrase;
- **formatting** becomes the secure wipe;
- the export is a **genuine FAT12 floppy image** (`LASTDISK.IMG`, exactly 1,474,560 bytes). It contains the self-opening file, could be written to an actual floppy, and opens in any disk tool.

## The problem
Ready.gov's emergency kit list includes "important family documents such as copies of insurance policies, identification and bank account records saved electronically or in a waterproof, portable container." Most households never put this together. When they do, it sits in one place: a drawer that burns, or a phone that is lost in the evacuation.

## Who it is for
- Households in wildfire, flood or storm areas preparing a go-bag.
- Adult children organising an ageing parent's essential papers.
- Renters and people who move often and keep documents scattered across apps.

## The promise
In twenty minutes, a household has one small encrypted disk image that holds the essentials. It fits in an email, a USB key, a relative's phone and a cloud drive all at once, and it opens offline in any modern browser with the passphrase. Redundancy beats capacity.

## Pillars
1. **The constraint is the feature.** The capacity meter shows the real geometry: sectors, filesystem overhead, viewer size and encoding overhead. It never shows a rounded marketing number.
2. **Open anywhere, forever-ish.** The exported file is plain HTML with its own small viewer. It needs no app, no account and no network, only a browser with WebCrypto.
3. **Security without theatre.** WebCrypto only, standard algorithms only, parameters from the OWASP Password Storage Cheat Sheet and a 96-bit random IV for AES-GCM (see `security.md`). No custom crypto. No passphrase recovery, and the UI says so plainly.
4. **Guided, not blank.** Fifteen essentials taken from Ready.gov's financial-preparedness list (https://www.ready.gov/financial-preparedness), grouped the way Ready.gov groups them, plus two groups of our own:
   - *Household identification:* (1) photo ID for each household member, (2) birth certificates, (3) Social Security card or national ID record.
   - *Financial and legal:* (4) housing payments (lease or mortgage statement), (5) insurance policies, (6) sources of income, (7) latest tax statement.
   - *Medical:* (8) physician information, (9) copies of health insurance cards, (10) immunization records, (11) medications.
   - *Household contacts:* (12) banking institutions, (13) insurance agents, (14) health professionals, (15) service providers.
   - *Our addition, not from Ready.gov:* a household plan (meeting place, who picks up whom, an out-of-area contact) and a property inventory written as text (room by room, no photos). The UI labels these as our suggestions.
5. **Practise the emergency.** A drill re-opens the exported file as a stranger would and confirms every item decrypts.
6. **Nothing leaves the device.** No server, no telemetry. Data at rest in the app is encrypted the same way as the export.
7. **Verified, not self-certified.** The floppy image is checked by tools we did not write: `fsck.fat` and `mtools` run in CI on every push. If a browser cannot run the `.HTM` (some phone file previews will not run scripts), the hosted app has an **Open a disk** page that opens any `.HTM` or `.IMG` locally. The README publishes the tested browser matrix, and only what was actually tested.

## Non-goals
- Cloud sync, sharing links or accounts.
- Legal advice on which documents count as valid copies.
- Storing passwords to other services. This is not a password manager.
