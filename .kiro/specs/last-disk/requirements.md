# Requirements Document — LAST DISK

## Introduction
LAST DISK is a static web app. It assembles a household's essential documents into one encrypted 1.44 MB disk, exported as a self-opening HTML file and as a genuine FAT12 floppy image that contains that file. Security rules are in `security.md`, and geometry rules are in `tech.md`.

Glossary: *item* = one document (image, PDF or text note). *Seal* = encrypt the disk and set the write-protect tab. *Drill* = re-open an exported file and verify it.

## Requirements

### Requirement 1 — The disk and its real capacity
**User Story:** As a user, I want to see exactly how much space is left on the disk, so that I choose what matters most.
#### Acceptance Criteria
1. THE system SHALL compute the content budget from `geometry.js`, as a breakdown of disk size, filesystem overhead, README, viewer, HTML wrapper, base64 overhead and container overhead. The breakdown SHALL be visible on tap.
2. THE capacity ring SHALL show used and free bytes and sectors, updated after every change.
3. IF adding an item would exceed the budget THEN the system SHALL refuse it and state the exact overflow in bytes, with options: compress further (if above the legibility floor), choose fewer pages, or remove another item.

### Requirement 2 — Checklist
**User Story:** As a user, I want a guided list, so that I know what to put on the disk.
#### Acceptance Criteria
1. THE system SHALL show the fifteen essentials listed in product.md pillar 4, in Ready.gov's four groups, plus "our addition" (text property inventory, household plan) labelled as not from Ready.gov.
2. THE system SHALL cite Ready.gov (Build a Kit and Financial Preparedness pages) with links as the basis of the checklist.
3. WHEN an item is added under a suggestion THEN that suggestion SHALL be ticked, and the overall progress SHALL show "n of 15 essentials".

### Requirement 3 — Adding items
**User Story:** As a user, I want to photograph or import documents and type short notes, so that everything fits in one place.
#### Acceptance Criteria
1. THE system SHALL accept images (camera capture on mobile, file import), PDFs (stored as-is) and text notes (≤ 4,000 characters).
2. WHEN an image is added THEN the system SHALL fit it with `fit.js` to its share of the remaining budget as tech.md defines. It SHALL use photocopy mode (grayscale, long edge ≥ 1,600 px) for document pages by default and photo mode on request, respecting the floor, and SHALL show the before and after size.
3. THE system SHALL let the user rename, re-categorise, reorder and remove items while the disk is unsealed.

### Requirement 4 — Seal and the write-protect tab
**User Story:** As a user, I want to lock the disk with a passphrase, so that a lost copy reveals nothing.
#### Acceptance Criteria
0. WHEN the user inserts a new disk THEN the system SHALL ask for a label and a passphrase entered twice, show the advisory strength estimate, and state that there is no recovery. The key stays in memory only (security.md rule 3).
1. WHEN the user seals THEN the system SHALL ask for the passphrase once more to confirm it.
2. THE system SHALL encrypt with the parameters in `security.md`, with a fresh salt and IV for every seal.
3. WHEN sealed THEN the floppy's write-protect tab SHALL slide to "protected" and editing SHALL be disabled until the user unseals with the passphrase.
4. IF the passphrase is wrong THEN the system SHALL show only "Wrong passphrase or damaged disk." and reveal nothing.

### Requirement 5 — Export
**User Story:** As a user, I want files I can store anywhere, so that one disaster cannot take every copy.
#### Acceptance Criteria
1. WHEN the user exports THEN the system SHALL produce `LASTDISK.HTM`: the viewer plus the base64 container, openable offline from `file://`.
2. WHEN the user exports the floppy image THEN the system SHALL produce `LASTDISK.IMG` of exactly 1,474,560 bytes. It SHALL be a valid FAT12 image whose root directory holds `LASTDISK.HTM` and `README.TXT`, and reading it with `fat12.readFiles` SHALL return both files byte-identical.
3. THE export screen SHALL suggest at least four places to keep copies (your email, a family member, a USB key in the go-bag, a cloud drive), and SHALL record the export date on the label.
4. THE system SHALL offer a printable label card: disk label, sealed date, where the copies are kept (user-entered), an optional passphrase *hint* (never the passphrase) and the address of the hosted Open a disk page.
5. THE CI workflow SHALL verify a generated image with `fsck.fat -n` and extract `LASTDISK.HTM` with `mcopy`, byte-identical to the original.

### Requirement 6 — The viewer
**User Story:** As whoever finds or receives the disk, I want to open it with only a browser, so that the documents are usable in an emergency.
#### Acceptance Criteria
1. WHEN `LASTDISK.HTM` is opened THEN it SHALL show the label (title, sealed date) and a passphrase field, and SHALL make no network request.
2. WHEN the passphrase is correct THEN it SHALL verify every item's SHA-256 and list the items by category. Images display inline, PDFs offer download, and notes show as text.
3. IF any hash mismatches or the header was altered THEN it SHALL refuse to show any item.
4. THE viewer SHALL be ≤ 24 KB and keyboard and screen-reader usable.

### Requirement 6b — Open a disk (fallback opener)
#### Acceptance Criteria
1. THE hosted app SHALL have an "Open a disk" page that opens a user-picked `.HTM` or `.IMG` locally (no upload) with the same decrypt and verify path as the viewer.
2. THE README SHALL list the browsers and platforms on which opening was actually tested, and nothing untested.

### Requirement 6c — Clean-room opener
#### Acceptance Criteria
1. `tools/clean-room-opener/open.mjs <file> <passphrase>` (Node 22) SHALL open `.HTM` and `.IMG` disks and print the manifest. It SHALL be written from `security.md` only.
2. A test SHALL seal random archives with the app code and open them with the clean-room opener.

### Requirement 7 — Drill
**User Story:** As a user, I want to practise opening my disk, so that I know it works before I need it.
#### Acceptance Criteria
1. WHEN the user runs a drill and picks an exported `.HTM` or `.IMG` THEN the system SHALL extract the container (from FAT12 if needed), decrypt it with the passphrase the user types, verify all hashes, and report "n of n items opened".
2. THE system SHALL store the last successful drill date and show "Last drill: <date>" on the label.

### Requirement 8 — Format (wipe)
#### Acceptance Criteria
1. WHEN the user formats the disk and confirms by typing FORMAT THEN the system SHALL delete the IndexedDB working set and reset the UI, with a drive-seek animation (static under reduced motion).

### Requirement 9 — Floppy interface and accessibility
#### Acceptance Criteria
1. THE main screen SHALL show an SVG 3.5-inch floppy with an editable label, a metal shutter that slides open when the disk is unsealed, the write-protect tab, and a capacity ring.
2. Optional synthesized drive sounds SHALL be off by default and SHALL never autoplay.
3. THE system SHALL be keyboard operable, pass WCAG 2.2 AA contrast, honour reduced motion, and never rely on colour alone.
