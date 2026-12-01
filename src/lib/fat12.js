/**
 * src/lib/fat12.js - FAT12 filesystem implementation for 1.44 MB floppy
 *
 * Layout:
 *   1 boot sector (512 bytes)
 *   2 FATs × 9 sectors (18 sectors)
 *   14 root directory sectors (224 entries)
 *   2847 data area sectors (1,457,664 bytes)
 *
 * Total: 2,880 sectors × 512 bytes = 1,474,560 bytes
 */

// Constants
const SECTOR_SIZE = 512;
const TOTAL_SECTORS = 2_880;
const BOOT_SECTORS = 1;
const FAT_COUNT = 2;
const FAT_SECTORS = 9;
const ROOT_DIR_SECTORS = 14;
const DATA_AREA_SECTORS = 2_847;
const ROOT_DIR_ENTRIES = 224;
const BYTES_PER_CLUSTER = 512;
const SECTORS_PER_CLUSTER = 1;
const TOTAL_DATA_CLUSTERS = DATA_AREA_SECTORS; // 1 sector per cluster

// Offsets (in sectors)
const FAT_OFFSET = BOOT_SECTORS;
const ROOT_DIR_OFFSET = FAT_OFFSET + (FAT_COUNT * FAT_SECTORS);
const DATA_AREA_OFFSET = ROOT_DIR_OFFSET + ROOT_DIR_SECTORS;

// Directory entry constants
const DIR_ENTRY_SIZE = 32;
const ATTR_ARCHIVE = 0x20;
const ATTR_VOLUME_LABEL = 0x08;

// FAT12 end-of-chain marker
const FAT12_EOC = 0xFFF;

/**
 * Read a 12-bit FAT entry for a given cluster number.
 * FAT12 entries are packed: each pair of clusters shares 3 bytes.
 *
 * @param {Uint8Array} fat - FAT bytes
 * @param {number} cluster - Cluster number
 * @returns {number} 12-bit FAT entry value
 */
export function readFAT12(fat, cluster) {
  const offset = Math.floor(cluster * 3 / 2);
  if (cluster % 2 === 0) {
    return fat[offset] | ((fat[offset + 1] & 0x0F) << 8);
  } else {
    return ((fat[offset] & 0xF0) >> 4) | (fat[offset + 1] << 4);
  }
}

/**
 * Write a 12-bit FAT entry for a given cluster number.
 *
 * @param {Uint8Array} fat - FAT bytes (mutated in place)
 * @param {number} cluster - Cluster number
 * @param {number} value - 12-bit value to write
 */
export function writeFAT12(fat, cluster, value) {
  const offset = Math.floor(cluster * 3 / 2);
  if (cluster % 2 === 0) {
    fat[offset] = value & 0xFF;
    fat[offset + 1] = (fat[offset + 1] & 0xF0) | ((value >> 8) & 0x0F);
  } else {
    fat[offset] = (fat[offset] & 0x0F) | ((value & 0x0F) << 4);
    fat[offset + 1] = (value >> 4) & 0xFF;
  }
}

/**
 * Encode a Date as a DOS date word (big-endian 16-bit):
 *   bits 15-9: year - 1980 (0–127)
 *   bits  8-5: month (1–12)
 *   bits  4-0: day (1–31)
 *
 * @param {Date} date
 * @returns {number} 16-bit DOS date value
 */
function dosDate(date) {
  const y = date.getFullYear() - 1980;
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return ((y & 0x7F) << 9) | ((m & 0x0F) << 5) | (d & 0x1F);
}

/**
 * Encode a Date as a DOS time word (16-bit):
 *   bits 15-11: hours (0–23)
 *   bits 10-5: minutes (0–59)
 *   bits  4-0: seconds / 2 (0–29)
 *
 * @param {Date} date
 * @returns {number} 16-bit DOS time value
 */
function dosTime(date) {
  const h = date.getHours();
  const m = date.getMinutes();
  const s = Math.floor(date.getSeconds() / 2);
  return ((h & 0x1F) << 11) | ((m & 0x3F) << 5) | (s & 0x1F);
}

/**
 * Format a 1.44 MB FAT12 disk image.
 *
 * @returns {Uint8Array} Formatted 1.44 MB disk image
 */
export function format() {
  const disk = new Uint8Array(TOTAL_SECTORS * SECTOR_SIZE);

  // Create boot sector
  const bootSector = createBootSector();
  disk.set(bootSector, 0);

  // Create FATs (both copies identical)
  const fat = createFAT();
  const fatOffset1 = FAT_OFFSET * SECTOR_SIZE;
  const fatOffset2 = (FAT_OFFSET + FAT_SECTORS) * SECTOR_SIZE;
  disk.set(fat, fatOffset1);
  disk.set(fat, fatOffset2);

  // Root directory and data area are initialized to zeros (empty)
  return disk;
}

/**
 * Create boot sector for FAT12 1.44 MB floppy.
 *
 * @returns {Uint8Array} 512-byte boot sector
 */
function createBootSector() {
  const sector = new Uint8Array(SECTOR_SIZE);

  // Jump instruction
  sector[0] = 0xEB; // JMP
  sector[1] = 0x3C; // Short jump displacement
  sector[2] = 0x90; // NOP

  // OEM identifier (8 bytes)
  const oem = 'LASTDISK';
  for (let i = 0; i < 8; i++) {
    sector[3 + i] = oem.charCodeAt(i);
  }

  let offset = 11;

  // Bytes per sector (512)
  writeU16LE(sector, offset, SECTOR_SIZE);
  offset += 2;

  // Sectors per cluster (1)
  sector[offset] = SECTORS_PER_CLUSTER;
  offset += 1;

  // Reserved sectors (1)
  writeU16LE(sector, offset, BOOT_SECTORS);
  offset += 2;

  // Number of FATs (2)
  sector[offset] = FAT_COUNT;
  offset += 1;

  // Root directory entries (224)
  writeU16LE(sector, offset, ROOT_DIR_ENTRIES);
  offset += 2;

  // Total sectors (2880)
  writeU16LE(sector, offset, TOTAL_SECTORS);
  offset += 2;

  // Media descriptor (0xF0 for 3.5" 1.44MB)
  sector[offset] = 0xF0;
  offset += 1;

  // Sectors per FAT (9)
  writeU16LE(sector, offset, FAT_SECTORS);
  offset += 2;

  // Sectors per track (18)
  writeU16LE(sector, offset, 18);
  offset += 2;

  // Number of heads (2)
  writeU16LE(sector, offset, 2);
  offset += 2;

  // Hidden sectors (0)
  writeU32LE(sector, offset, 0);
  offset += 4;

  // Total sectors (large) (0 — using 16-bit value above)
  writeU32LE(sector, offset, 0);
  offset += 4;

  // Drive number (0x00)
  sector[offset] = 0x00;
  offset += 1;

  // Reserved
  sector[offset] = 0x00;
  offset += 1;

  // Boot signature (0x29)
  sector[offset] = 0x29;
  offset += 1;

  // Volume serial number (arbitrary)
  writeU32LE(sector, offset, 0x12345678);
  offset += 4;

  // Volume label (11 bytes) — matches the root-directory volume-label entry
  const label = 'LAST DISK  ';
  for (let i = 0; i < 11; i++) {
    sector[offset + i] = label.charCodeAt(i);
  }
  offset += 11;

  // File system type (8 bytes)
  const fsType = 'FAT12   ';
  for (let i = 0; i < 8; i++) {
    sector[offset + i] = fsType.charCodeAt(i);
  }
  // offset += 8;  (not used further)

  // Boot signature (0x55AA)
  sector[510] = 0x55;
  sector[511] = 0xAA;

  return sector;
}

/**
 * Create FAT12 file allocation table (initial reserved entries only).
 * The chain entries for files are written by writeFiles().
 *
 * @returns {Uint8Array} FAT sectors (9 sectors × 512 bytes)
 */
function createFAT() {
  const fatBytes = FAT_SECTORS * SECTOR_SIZE;
  const fat = new Uint8Array(fatBytes);

  // Cluster 0: media descriptor 0xF0 → entry = 0xFF0
  // Cluster 1: reserved         → entry = 0xFFF (EOC)
  // Packed as 3 bytes: F0 FF FF
  fat[0] = 0xF0;
  fat[1] = 0xFF;
  fat[2] = 0xFF;

  return fat;
}

/**
 * Write files to a formatted disk image.
 * Updates both FAT copies and writes valid directory entries with dates.
 * Adds a volume-label entry as the first root-directory entry.
 *
 * @param {Uint8Array} disk - Formatted disk image (from format())
 * @param {Array<{name: string, data: Uint8Array, date?: Date}>} files
 * @param {Object} [options]
 * @param {string} [options.volumeLabel] - 11-char volume label (default 'LAST DISK  ')
 * @param {Date} [options.date] - Timestamp for all entries (default: now)
 * @returns {Uint8Array} Disk with files written (same reference)
 * @throws {Error} If files don't fit or disk is invalid
 */
export function writeFiles(disk, files, options = {}) {
  if (disk.byteLength !== TOTAL_SECTORS * SECTOR_SIZE) {
    throw new Error('Invalid disk size');
  }

  const stamp = options.date instanceof Date ? options.date : new Date();
  const volumeLabel = (options.volumeLabel || 'LAST DISK  ').slice(0, 11).padEnd(11).toUpperCase();

  // Extract both FAT copies
  const fat1Offset = FAT_OFFSET * SECTOR_SIZE;
  const fat2Offset = (FAT_OFFSET + FAT_SECTORS) * SECTOR_SIZE;
  const fatBytes = FAT_SECTORS * SECTOR_SIZE;
  const fat = disk.slice(fat1Offset, fat1Offset + fatBytes);

  // Root directory entry index — start at 0 for the volume label
  let rootDirEntry = 0;

  // Write volume-label entry as entry 0
  const volEntry = createVolumeLabelEntry(volumeLabel, stamp);
  const volOffset = (ROOT_DIR_OFFSET * SECTOR_SIZE) + (rootDirEntry * DIR_ENTRY_SIZE);
  disk.set(volEntry, volOffset);
  rootDirEntry += 1;

  // First free data cluster
  let currentCluster = 2;

  for (const file of files) {
    if (rootDirEntry >= ROOT_DIR_ENTRIES) {
      throw new Error('Too many files for root directory');
    }

    const fileDate = file.date instanceof Date ? file.date : stamp;
    const fileSize = file.data.byteLength;
    const clustersNeeded = fileSize === 0 ? 0 : Math.ceil(fileSize / BYTES_PER_CLUSTER);

    if (currentCluster + clustersNeeded > 2 + TOTAL_DATA_CLUSTERS) {
      throw new Error('File too large or not enough space');
    }

    const startCluster = clustersNeeded === 0 ? 0 : currentCluster;

    if (clustersNeeded > 0) {
      // Write file data to clusters and build the FAT chain
      let fileOffset = 0;
      for (let i = 0; i < clustersNeeded; i++) {
        const cluster = currentCluster + i;
        const diskOffset =
          DATA_AREA_OFFSET * SECTOR_SIZE + (cluster - 2) * BYTES_PER_CLUSTER;
        const bytesToWrite = Math.min(BYTES_PER_CLUSTER, fileSize - fileOffset);
        disk.set(file.data.slice(fileOffset, fileOffset + bytesToWrite), diskOffset);
        fileOffset += bytesToWrite;

        // Write FAT entry: point to next cluster or EOC for last
        const isLast = i === clustersNeeded - 1;
        writeFAT12(fat, cluster, isLast ? FAT12_EOC : cluster + 1);
      }
      currentCluster += clustersNeeded;
    }

    // Create directory entry with valid date/time
    const dirEntry = createDirectoryEntry(file.name, fileSize, startCluster, fileDate);
    const dirOffset =
      (ROOT_DIR_OFFSET * SECTOR_SIZE) + (rootDirEntry * DIR_ENTRY_SIZE);
    disk.set(dirEntry, dirOffset);
    rootDirEntry += 1;
  }

  // Write updated FAT to both copies
  disk.set(fat, fat1Offset);
  disk.set(fat, fat2Offset);

  return disk;
}

/**
 * Create a volume-label directory entry.
 *
 * @param {string} label - 11-character label
 * @param {Date} date
 * @returns {Uint8Array} 32-byte directory entry
 */
function createVolumeLabelEntry(label, date) {
  const entry = new Uint8Array(DIR_ENTRY_SIZE);

  // Name: 11 bytes, no extension split
  for (let i = 0; i < 11; i++) {
    entry[i] = label.charCodeAt(i);
  }

  // Attributes: volume label
  entry[11] = ATTR_VOLUME_LABEL;

  const dTime = dosTime(date);
  const dDate = dosDate(date);
  // Creation time (offset 14)
  writeU16LE(entry, 14, dTime);
  // Creation date (offset 16)
  writeU16LE(entry, 16, dDate);
  // Write time (offset 22)
  writeU16LE(entry, 22, dTime);
  // Write date (offset 24)
  writeU16LE(entry, 24, dDate);

  // No cluster, no size
  writeU16LE(entry, 26, 0);
  writeU32LE(entry, 28, 0);

  return entry;
}

/**
 * Create a FAT12 directory entry for a regular file.
 *
 * Directory entry layout (32 bytes):
 *   [0-7]   name (8 bytes, padded with spaces)
 *   [8-10]  extension (3 bytes, padded with spaces)
 *   [11]    attributes
 *   [12]    reserved
 *   [13]    creation time (tenths of second)
 *   [14-15] creation time
 *   [16-17] creation date
 *   [18-19] last access date
 *   [20-21] high cluster word (always 0 in FAT12)
 *   [22-23] write time
 *   [24-25] write date
 *   [26-27] first cluster (little-endian u16)
 *   [28-31] file size (little-endian u32)
 *
 * @param {string} filename - 8.3 filename (must be uppercase)
 * @param {number} filesize - File size in bytes
 * @param {number} startCluster - Starting cluster number
 * @param {Date} date - Timestamp for creation/write dates
 * @returns {Uint8Array} 32-byte directory entry
 */
function createDirectoryEntry(filename, filesize, startCluster, date) {
  const entry = new Uint8Array(DIR_ENTRY_SIZE);

  // Filename (8 bytes) + extension (3 bytes)
  const parts = filename.split('.');
  const name = (parts[0] || '').padEnd(8).slice(0, 8).toUpperCase();
  const ext = (parts[1] || '').padEnd(3).slice(0, 3).toUpperCase();

  for (let i = 0; i < 8; i++) {
    entry[i] = name.charCodeAt(i);
  }
  for (let i = 0; i < 3; i++) {
    entry[8 + i] = ext.charCodeAt(i);
  }

  // Attributes: archive
  entry[11] = ATTR_ARCHIVE;

  // Reserved
  entry[12] = 0;

  // Creation time (tenths of second)
  entry[13] = 0;

  const dTime = dosTime(date);
  const dDate = dosDate(date);

  // Creation time (offset 14)
  writeU16LE(entry, 14, dTime);
  // Creation date (offset 16)
  writeU16LE(entry, 16, dDate);
  // Last access date (offset 18)
  writeU16LE(entry, 18, dDate);
  // High word of first cluster (always 0 in FAT12, offset 20)
  writeU16LE(entry, 20, 0);
  // Write time (offset 22)
  writeU16LE(entry, 22, dTime);
  // Write date (offset 24)
  writeU16LE(entry, 24, dDate);
  // First cluster (offset 26)
  writeU16LE(entry, 26, startCluster);
  // File size (offset 28)
  writeU32LE(entry, 28, filesize);

  return entry;
}

/**
 * Read files from a disk image by following FAT chains.
 *
 * @param {Uint8Array} disk - Disk image
 * @returns {Array<{name: string, data: Uint8Array, size: number}>}
 */
export function readFiles(disk) {
  if (disk.byteLength !== TOTAL_SECTORS * SECTOR_SIZE) {
    throw new Error('Invalid disk size');
  }

  const fat = disk.slice(
    FAT_OFFSET * SECTOR_SIZE,
    FAT_OFFSET * SECTOR_SIZE + FAT_SECTORS * SECTOR_SIZE
  );

  const files = [];
  const rootDirOffset = ROOT_DIR_OFFSET * SECTOR_SIZE;

  for (let i = 0; i < ROOT_DIR_ENTRIES; i++) {
    const entryOffset = rootDirOffset + i * DIR_ENTRY_SIZE;
    const entry = disk.slice(entryOffset, entryOffset + DIR_ENTRY_SIZE);

    // End of directory (first byte = 0)
    if (entry[0] === 0) break;

    // Deleted entry (first byte = 0xE5)
    if (entry[0] === 0xE5) continue;

    // Skip volume label and other special entries
    const attrs = entry[11];
    if (attrs & ATTR_VOLUME_LABEL) continue;
    if (attrs & 0x10) continue; // subdirectory

    // Parse filename
    const namePart = new TextDecoder().decode(entry.slice(0, 8)).trimEnd();
    const extPart = new TextDecoder().decode(entry.slice(8, 11)).trimEnd();
    const filename = extPart ? `${namePart}.${extPart}` : namePart;

    // Get file size and start cluster
    const filesize = readU32LE(entry, 28);
    const startCluster = readU16LE(entry, 26);

    // Follow FAT chain to collect cluster list
    const clusters = [];
    if (filesize > 0 && startCluster >= 2) {
      let cluster = startCluster;
      const maxClusters = Math.ceil(filesize / BYTES_PER_CLUSTER) + 1; // +1 safety
      while (cluster >= 2 && cluster < 0xFF8 && clusters.length <= maxClusters) {
        clusters.push(cluster);
        cluster = readFAT12(fat, cluster);
      }
    }

    // Read file data from clusters
    const fileData = new Uint8Array(filesize);
    let fileOffset = 0;
    for (const cluster of clusters) {
      if (fileOffset >= filesize) break;
      const diskOffset =
        DATA_AREA_OFFSET * SECTOR_SIZE + (cluster - 2) * BYTES_PER_CLUSTER;
      const bytesToRead = Math.min(BYTES_PER_CLUSTER, filesize - fileOffset);
      fileData.set(disk.slice(diskOffset, diskOffset + bytesToRead), fileOffset);
      fileOffset += bytesToRead;
    }

    files.push({ name: filename, data: fileData, size: filesize });
  }

  return files;
}

/**
 * Convert filename to 8.3 format.
 *
 * @param {string} filename - Original filename
 * @returns {string} 11-character 8.3 formatted filename (uppercase, space-padded)
 */
export function to83(filename) {
  const parts = filename.split('.');
  const name = (parts[0] || '').slice(0, 8).padEnd(8).toUpperCase();
  const ext = (parts[1] || '').slice(0, 3).padEnd(3).toUpperCase();
  return `${name}${ext}`.slice(0, 11);
}

// ── Little-endian helpers ─────────────────────────────────────────────────

function writeU16LE(array, offset, value) {
  array[offset] = value & 0xFF;
  array[offset + 1] = (value >>> 8) & 0xFF;
}

function writeU32LE(array, offset, value) {
  array[offset] = value & 0xFF;
  array[offset + 1] = (value >>> 8) & 0xFF;
  array[offset + 2] = (value >>> 16) & 0xFF;
  array[offset + 3] = (value >>> 24) & 0xFF;
}

function readU16LE(array, offset) {
  return array[offset] | (array[offset + 1] << 8);
}

function readU32LE(array, offset) {
  return (
    (array[offset] |
      (array[offset + 1] << 8) |
      (array[offset + 2] << 16) |
      (array[offset + 3] << 24)) >>> 0
  );
}
