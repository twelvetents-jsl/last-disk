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

// Offsets
const FAT_OFFSET = BOOT_SECTORS;
const ROOT_DIR_OFFSET = FAT_OFFSET + (FAT_COUNT * FAT_SECTORS);
const DATA_AREA_OFFSET = ROOT_DIR_OFFSET + ROOT_DIR_SECTORS;

// Directory entry constants
const DIR_ENTRY_SIZE = 32;
const ATTR_ARCHIVE = 0x20;
const ATTR_READ_ONLY = 0x01;

/**
 * Format a 1.44 MB FAT12 disk image
 * 
 * @returns {Uint8Array} Formatted 1.44 MB disk image
 */
export function format() {
  const disk = new Uint8Array(TOTAL_SECTORS * SECTOR_SIZE);

  // Create boot sector
  const bootSector = createBootSector();
  disk.set(bootSector, 0);

  // Create FATs
  const fat = createFAT();
  const fatOffset1 = FAT_OFFSET * SECTOR_SIZE;
  const fatOffset2 = (FAT_OFFSET + FAT_SECTORS) * SECTOR_SIZE;
  disk.set(fat, fatOffset1);
  disk.set(fat, fatOffset2);

  // Root directory is initialized to zeros (empty)
  // Data area is initialized to zeros (empty)

  return disk;
}

/**
 * Create boot sector for FAT12 1.44 MB floppy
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

  // Total sectors (large) (0 - using 16-bit value above)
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

  // Volume label (11 bytes)
  const label = 'LASTDISK   ';
  for (let i = 0; i < 11; i++) {
    sector[offset + i] = label.charCodeAt(i);
  }
  offset += 11;

  // File system type (8 bytes)
  const fsType = 'FAT12   ';
  for (let i = 0; i < 8; i++) {
    sector[offset + i] = fsType.charCodeAt(i);
  }
  offset += 8;

  // Boot signature (0x55AA)
  sector[510] = 0x55;
  sector[511] = 0xAA;

  return sector;
}

/**
 * Create FAT12 file allocation table
 * 
 * @returns {Uint8Array} FAT sectors (9 sectors × 512 bytes)
 */
function createFAT() {
  const fatBytes = FAT_SECTORS * SECTOR_SIZE;
  const fat = new Uint8Array(fatBytes);

  // FAT12 entries are 1.5 bytes each
  // Cluster 0 and 1 are reserved
  
  // Cluster 0: media descriptor
  fat[0] = 0xF0;
  fat[1] = 0xFF;
  fat[2] = 0xFF;

  // Cluster 1: reserved (EOF)
  fat[3] = 0xFF;
  fat[4] = 0xFF;
  fat[5] = 0xFF;

  // Rest of FAT is zeros (free clusters)

  return fat;
}

/**
 * Write files to a formatted disk image
 * 
 * @param {Uint8Array} disk - Formatted disk image (from format())
 * @param {Array<Object>} files - Array of {name, data} where name is 8.3 and data is Uint8Array
 * @returns {Uint8Array} Disk with files written
 * @throws {Error} If files don't fit or disk is invalid
 */
export function writeFiles(disk, files) {
  if (disk.byteLength !== TOTAL_SECTORS * SECTOR_SIZE) {
    throw new Error('Invalid disk size');
  }

  let currentCluster = 2; // First data cluster
  let rootDirEntry = 0;

  // Write each file
  for (const file of files) {
    if (rootDirEntry >= ROOT_DIR_ENTRIES) {
      throw new Error('Too many files for root directory');
    }

    // Allocate clusters for this file
    const clustersNeeded = Math.ceil(file.data.byteLength / BYTES_PER_CLUSTER);
    const startCluster = currentCluster;

    if (currentCluster + clustersNeeded > 2_847) {
      throw new Error('File too large or not enough space');
    }

    // Write file data to clusters
    let fileOffset = 0;
    for (let i = 0; i < clustersNeeded; i++) {
      const cluster = currentCluster + i;
      const diskOffset = DATA_AREA_OFFSET * SECTOR_SIZE + (cluster - 2) * BYTES_PER_CLUSTER;
      const bytesToWrite = Math.min(BYTES_PER_CLUSTER, file.data.byteLength - fileOffset);
      disk.set(file.data.slice(fileOffset, fileOffset + bytesToWrite), diskOffset);
      fileOffset += bytesToWrite;
    }

    // Create directory entry
    const dirEntry = createDirectoryEntry(file.name, file.data.byteLength, startCluster);
    const dirOffset = (ROOT_DIR_OFFSET * SECTOR_SIZE) + (rootDirEntry * DIR_ENTRY_SIZE);
    disk.set(dirEntry, dirOffset);

    currentCluster += clustersNeeded;
    rootDirEntry += 1;
  }

  return disk;
}

/**
 * Create a FAT12 directory entry
 * 
 * @param {string} filename - 8.3 filename (must be uppercase)
 * @param {number} filesize - File size in bytes
 * @param {number} startCluster - Starting cluster number
 * @returns {Uint8Array} 32-byte directory entry
 */
function createDirectoryEntry(filename, filesize, startCluster) {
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

  // Attributes (1 byte) - archive
  entry[11] = ATTR_ARCHIVE;

  // Reserved (1 byte)
  entry[12] = 0;

  // Creation time (tenths of second, 1 byte)
  entry[13] = 0;

  // Creation time (2 bytes, little-endian) - 00:00:00
  writeU16LE(entry, 14, 0);

  // Creation date (2 bytes, little-endian) - 1980-01-01
  writeU16LE(entry, 16, 0);

  // Last access date (2 bytes, little-endian)
  writeU16LE(entry, 18, 0);

  // High word of first cluster (2 bytes) - 0 for FAT12
  writeU16LE(entry, 20, 0);

  // Write time (2 bytes, little-endian) - 00:00:00
  writeU16LE(entry, 22, 0);

  // Write date (2 bytes, little-endian) - 1980-01-01
  writeU16LE(entry, 24, 0);

  // First cluster (2 bytes, little-endian)
  writeU16LE(entry, 26, startCluster);

  // File size (4 bytes, little-endian)
  writeU32LE(entry, 28, filesize);

  return entry;
}

/**
 * Read files from a disk image
 * 
 * @param {Uint8Array} disk - Disk image
 * @returns {Array<Object>} Array of {name, data, size}
 */
export function readFiles(disk) {
  if (disk.byteLength !== TOTAL_SECTORS * SECTOR_SIZE) {
    throw new Error('Invalid disk size');
  }

  const files = [];
  const rootDirOffset = ROOT_DIR_OFFSET * SECTOR_SIZE;

  for (let i = 0; i < ROOT_DIR_ENTRIES; i++) {
    const entryOffset = rootDirOffset + (i * DIR_ENTRY_SIZE);
    const entry = disk.slice(entryOffset, entryOffset + DIR_ENTRY_SIZE);

    // Check if entry is free (first byte = 0xE5) or end of directory (first byte = 0)
    if (entry[0] === 0xE5 || entry[0] === 0) {
      continue;
    }

    // Parse filename
    const name = new TextDecoder().decode(entry.slice(0, 8)).trim();
    const ext = new TextDecoder().decode(entry.slice(8, 11)).trim();
    const filename = ext ? `${name}.${ext}` : name;

    // Get file size
    const filesize = readU32LE(entry, 28);

    // Get start cluster
    const startCluster = readU16LE(entry, 26);

    // Read file data
    const fileData = new Uint8Array(filesize);
    let fileOffset = 0;
    let currentCluster = startCluster;

    while (fileOffset < filesize && currentCluster < 2_847) {
      const diskOffset = DATA_AREA_OFFSET * SECTOR_SIZE + (currentCluster - 2) * BYTES_PER_CLUSTER;
      const bytesToRead = Math.min(BYTES_PER_CLUSTER, filesize - fileOffset);
      fileData.set(disk.slice(diskOffset, diskOffset + bytesToRead), fileOffset);
      fileOffset += bytesToRead;
      
      // For this simplified implementation, assume linear allocation
      currentCluster += 1;
    }

    files.push({ name: filename, data: fileData, size: filesize });
  }

  return files;
}

/**
 * Convert filename to 8.3 format
 * 
 * @param {string} filename - Original filename
 * @returns {string} 8.3 formatted filename (uppercase)
 */
export function to83(filename) {
  const parts = filename.split('.');
  const name = (parts[0] || '').slice(0, 8).padEnd(8).toUpperCase();
  const ext = (parts[1] || '').slice(0, 3).padEnd(3).toUpperCase();
  return `${name}${ext}`.slice(0, 11);
}

// Helper functions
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
  return (array[offset] |
    (array[offset + 1] << 8) |
    (array[offset + 2] << 16) |
    (array[offset + 3] << 24)) >>> 0;
}
