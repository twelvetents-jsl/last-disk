/**
 * src/lib/geometry.js - Disk geometry and budget breakdown
 * 
 * Single source of truth for LAST DISK capacity calculations.
 * FAT12 1.44 MB floppy: 80 tracks × 2 sides × 18 sectors × 512 bytes = 1,474,560 bytes
 */

// Disk constants
export const DISK_SIZE = 1_474_560; // bytes: 80 tracks × 2 sides × 18 sectors × 512 bytes
export const SECTOR_SIZE = 512;
export const TOTAL_SECTORS = 2_880;

// FAT12 layout
export const BOOT_SECTORS = 1;
export const FAT_COUNT = 2;
export const FAT_SECTORS_PER_FAT = 9;
export const FAT_SECTORS_TOTAL = FAT_COUNT * FAT_SECTORS_PER_FAT; // 18 sectors
export const ROOT_DIR_SECTORS = 14; // 224 entries × 32 bytes per entry = 7,168 bytes
export const ROOT_DIR_ENTRIES = 224;

// Data area
export const RESERVED_SECTORS = BOOT_SECTORS + FAT_SECTORS_TOTAL + ROOT_DIR_SECTORS;
export const DATA_AREA_SECTORS = TOTAL_SECTORS - RESERVED_SECTORS;
export const DATA_AREA_BYTES = DATA_AREA_SECTORS * SECTOR_SIZE;
export const SECTORS_PER_CLUSTER = 1; // One sector per cluster for 1.44 MB

// Filesystem overhead
export const BOOT_BYTES = BOOT_SECTORS * SECTOR_SIZE;
export const FAT_BYTES = FAT_SECTORS_TOTAL * SECTOR_SIZE;
export const ROOT_DIR_BYTES = ROOT_DIR_SECTORS * SECTOR_SIZE;
export const FILESYSTEM_OVERHEAD = BOOT_BYTES + FAT_BYTES + ROOT_DIR_BYTES;

// Files on disk: LASTDISK.HTM and README.TXT
export const README_CONTENT = 'Please open LASTDISK.HTM in a web browser.\n';
export const README_BYTES = README_CONTENT.length;

// Container format overhead
// LDSK header: magic(4) + version(1) + kdf(1) + iterations(4) + salt(16) + iv(12) + ciphertext_len(4) + tag(16) = 58 bytes
// Archive header: manifest_len(4) + manifest JSON + file data
export const LDSK_HEADER_BYTES = 58; // Fixed container header
export const ARCHIVE_HEADER_BYTES = 4; // u32 for manifest length
export const CIPHERTEXT_TAG_BYTES = 16; // AES-GCM 128-bit tag

/**
 * Calculate budget for user content
 * 
 * This accounts for:
 * - Viewer HTML embedded in LASTDISK.HTM as base64
 * - FAT12 filesystem overhead
 * - Container format overhead (LDSK header + archive header)
 * - Manifest JSON (SHA-256 hex strings, names, etc.)
 * - Base64 encoding overhead when wrapping LDSK container in HTML
 * 
 * @param {number} viewerBytes - Size of viewer.html (unminified)
 * @param {Array<Object>} items - Array of {name, type, size, sha256} objects
 * @returns {number} Bytes available for user content
 */
export function calculateUserBudget(viewerBytes, items = []) {
  // Estimate manifest JSON size
  // Each item: "name":"...",type:"...",size:0,offset:0,sha256:"..."
  const manifestItemEstimate = items.reduce((acc, item) => {
    return acc + 
      item.name.length + 
      (item.type ? item.type.length : 0) + 
      64 + // sha256 hex string length
      40; // JSON overhead for each item
  }, 2); // {} brackets
  
  const manifestBytes = manifestItemEstimate;
  
  // Calculate cluster allocation for each file
  // README.TXT
  const readmeClusterBytes = Math.ceil(README_BYTES / SECTOR_SIZE) * SECTOR_SIZE;
  
  // LASTDISK.HTM contains viewer + base64-encoded LDSK container
  // The HTML wrapper and base64 encoding have overhead
  const htmlWrapperBytes = 500; // Estimate for HTML structure around viewer
  const viewerAndWrapperBytes = htmlWrapperBytes + viewerBytes;
  const lastdiskHtmClusterBytes = Math.ceil(viewerAndWrapperBytes / SECTOR_SIZE) * SECTOR_SIZE;
  
  // Total cluster space used by system files
  const systemFileClusterBytes = readmeClusterBytes + lastdiskHtmClusterBytes;
  
  // Available space in data area after system files
  const availableDataBytes = DATA_AREA_BYTES - systemFileClusterBytes;
  
  // Subtract container overhead
  // LDSK header doesn't add to plaintext size, but the AES-GCM tag does
  const containerOverhead = LDSK_HEADER_BYTES + ARCHIVE_HEADER_BYTES + CIPHERTEXT_TAG_BYTES + manifestBytes;
  
  // Base64 encoding increases size by ~33% (3 bytes → 4 bytes)
  // The base64-encoded LDSK blob sits inside HTML script tag
  // Effective: plaintext_size * 4/3 ≈ plaintext_size * 1.33
  // So if we have X bytes for ciphertext, we can store about X * 3/4 bytes of plaintext
  
  const usableBytes = Math.floor((availableDataBytes - containerOverhead) * 3 / 4);
  
  return Math.max(0, usableBytes);
}

/**
 * Break down the disk budget into components
 * 
 * @param {number} viewerBytes - Size of viewer.html
 * @param {number} usedBytes - Current used bytes for user content
 * @returns {Object} Budget breakdown with all components
 */
export function budgetBreakdown(viewerBytes, usedBytes = 0) {
  const userBudget = calculateUserBudget(viewerBytes);
  
  return {
    // Physical constraints
    totalDiskBytes: DISK_SIZE,
    totalSectors: TOTAL_SECTORS,
    sectorBytes: SECTOR_SIZE,
    
    // Filesystem layout
    reservedBytes: FILESYSTEM_OVERHEAD,
    dataAreaBytes: DATA_AREA_BYTES,
    
    // System files
    readmeBytes: README_BYTES,
    viewerBytes,
    
    // Container overhead
    containerHeaderBytes: LDSK_HEADER_BYTES,
    archiveHeaderBytes: ARCHIVE_HEADER_BYTES,
    ciphertextTagBytes: CIPHERTEXT_TAG_BYTES,
    
    // User budget
    userBudgetBytes: userBudget,
    usedBytes,
    remainingBytes: Math.max(0, userBudget - usedBytes),
    usedPercent: userBudget > 0 ? (usedBytes / userBudget) * 100 : 0,
  };
}

/**
 * Validate that content fits within budget
 * 
 * @param {number} contentBytes - Total bytes of content to add
 * @param {number} usedBytes - Current used bytes
 * @param {number} availableBudget - Available budget
 * @returns {Object} {fits: boolean, shortfallBytes?: number}
 */
export function validateFit(contentBytes, usedBytes, availableBudget) {
  const totalBytes = usedBytes + contentBytes;
  const fits = totalBytes <= availableBudget;
  
  return {
    fits,
    shortfallBytes: !fits ? totalBytes - availableBudget : 0,
  };
}
