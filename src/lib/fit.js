/**
 * src/lib/fit.js - Pure image fitting logic (scale/quality search)
 * 
 * Determines which scale and quality to try next based on mock size function.
 * No DOM, no OffscreenCanvas - pure logic for testing.
 */

/**
 * Fit strategy: find scale and quality that keeps encoded size under target
 * 
 * @param {Object} params - {currentScale, currentQuality, targetBytes, getSize, mode}
 * @param {number} params.currentScale - Current long edge in pixels
 * @param {number} params.currentQuality - Current quality (0-1)
 * @param {number} params.targetBytes - Target encoded size in bytes
 * @param {Function} params.getSize - Async (scale, quality) => bytes
 * @param {string} params.mode - 'photocopy' or 'photo'
 * @returns {Promise<Object>} {scale, quality, bytes} or null if cannot fit
 */
export async function findFit(params) {
  const { currentScale, currentQuality, targetBytes, getSize, mode } = params;

  const minScale = mode === 'photocopy' ? 1600 : 1024;
  const minQuality = 0.5;

  // Start with current parameters
  let scale = currentScale || minScale;
  let quality = currentQuality || 1.0;
  let lastGoodScale = null;
  let lastGoodQuality = null;

  // Try current params first
  let bytes = await getSize(scale, quality);
  if (bytes <= targetBytes) {
    lastGoodScale = scale;
    lastGoodQuality = quality;
  }

  // If too big, reduce quality first
  while (bytes > targetBytes && quality > minQuality) {
    quality = Math.max(minQuality, quality - 0.1);
    bytes = await getSize(scale, quality);
    if (bytes <= targetBytes) {
      lastGoodScale = scale;
      lastGoodQuality = quality;
    }
  }

  // If still too big, reduce scale
  while (bytes > targetBytes && scale > minScale) {
    quality = 1.0; // Reset quality when reducing scale
    scale = Math.max(minScale, scale - 100);
    bytes = await getSize(scale, quality);
    if (bytes <= targetBytes) {
      lastGoodScale = scale;
      lastGoodQuality = quality;
    }
  }

  // If we found a good fit, return it
  if (lastGoodScale !== null) {
    return {
      scale: lastGoodScale,
      quality: lastGoodQuality,
      bytes: await getSize(lastGoodScale, lastGoodQuality),
    };
  }

  // Cannot fit at minimum scale/quality
  return null;
}

/**
 * Calculate quality decrease amount based on target reduction
 * 
 * @param {number} currentBytes - Current encoded size
 * @param {number} targetBytes - Target encoded size
 * @returns {number} Quality decrease (0-1)
 */
export function qualityDecrease(currentBytes, targetBytes) {
  if (currentBytes <= 0) return 0;
  const ratio = targetBytes / currentBytes;
  // Rough heuristic: each 0.1 quality reduction saves ~15% bytes
  return Math.min(0.5, (1 - ratio) * 0.5);
}

/**
 * Calculate scale decrease amount based on target reduction
 * 
 * @param {number} currentBytes - Current encoded size
 * @param {number} targetBytes - Target encoded size
 * @returns {number} Scale decrease in pixels
 */
export function scaleDecrease(currentBytes, targetBytes) {
  if (currentBytes <= 0) return 100;
  const ratio = targetBytes / currentBytes;
  // Rough heuristic: scale reduction is roughly linear with size reduction
  // If we need 50% reduction, reduce long edge by ~20% (0.5 ^ 0.5)
  const scaleFactor = Math.sqrt(ratio);
  return Math.max(100, Math.round((1 - scaleFactor) * 500));
}
