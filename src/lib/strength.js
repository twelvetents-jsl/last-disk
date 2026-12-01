/**
 * src/lib/strength.js - Passphrase entropy estimation (advisory only)
 * 
 * Does NOT block passphrases of 12+ characters. Never rejects user input.
 * Estimates entropy from length and character classes, nudges toward
 * four or more random words.
 */

/**
 * Estimate entropy of a passphrase
 * 
 * @param {string} passphrase - User passphrase
 * @returns {Object} {bits, score, feedback}
 *   - bits: estimated entropy in bits (0-128)
 *   - score: 0-4 (0=weak, 1=fair, 2=good, 3=strong, 4=very strong)
 *   - feedback: string with friendly advice
 */
export function estimateEntropy(passphrase) {
  if (!passphrase || passphrase.length === 0) {
    return {
      bits: 0,
      score: 0,
      feedback: 'Passphrase is empty.',
    };
  }

  // Character class detection
  const hasLower = /[a-z]/.test(passphrase);
  const hasUpper = /[A-Z]/.test(passphrase);
  const hasDigit = /[0-9]/.test(passphrase);
  const hasSpecial = /[^a-zA-Z0-9]/.test(passphrase);

  // Estimate character pool size
  let poolSize = 0;
  if (hasLower) poolSize += 26;
  if (hasUpper) poolSize += 26;
  if (hasDigit) poolSize += 10;
  if (hasSpecial) poolSize += 32; // Common special characters

  // Shannon entropy: bits = length * log2(poolSize)
  const bits = passphrase.length * Math.log2(poolSize);

  // Detect if it looks like random words (4+ words separated by spaces or hyphens)
  const words = passphrase.split(/[\s\-]+/).filter(w => w.length > 0);
  const isRandomWords = words.length >= 4 && words.every(w => /^[a-z]+$/i.test(w));

  // If it's random words, boost entropy estimate (more memorable, still strong)
  let adjustedBits = bits;
  if (isRandomWords) {
    // Each word contributes ~11 bits (from a 2048-word diceware list)
    adjustedBits = Math.max(bits, words.length * 11);
  }

  // Score based on entropy
  let score;
  if (adjustedBits < 30) score = 0;
  else if (adjustedBits < 50) score = 1;
  else if (adjustedBits < 70) score = 2;
  else if (adjustedBits < 90) score = 3;
  else score = 4;

  // Generate feedback
  let feedback = [];

  // Steering rule: nudge toward four or more random words first.
  if (!isRandomWords && (adjustedBits < 60 || passphrase.length < 16)) {
    feedback.push('Try four or more random words, like "lantern quiet maple orbit"' +
      (hasUpper && hasDigit && hasSpecial ? '.' : ', or mix in uppercase letters, numbers and symbols.'));
  }

  if (passphrase.length < 12) {
    feedback.push('Use at least 12 characters.');
  }

  if (isRandomWords) {
    feedback = [`Great: ${words.length} random words (${adjustedBits.toFixed(0)} bits).`];
  }

  if (adjustedBits >= 60 && feedback.length === 0) {
    feedback.push('Good passphrase strength.');
  }

  return {
    bits: Math.round(adjustedBits),
    score,
    feedback: feedback.join(' '),
  };
}

/**
 * Get emoji indicator for strength score
 * 
 * @param {number} score - Score from 0-4
 * @returns {string} Emoji indicator
 */
export function strengthEmoji(score) {
  const emojis = ['❌', '⚠️', '👍', '💪', '🔥'];
  return emojis[Math.min(4, Math.max(0, score))];
}

/**
 * Get color class for strength score (for styling)
 * 
 * @param {number} score - Score from 0-4
 * @returns {string} Color class name
 */
export function strengthColor(score) {
  const colors = ['error', 'warning', 'neutral', 'good', 'very-good'];
  return colors[Math.min(4, Math.max(0, score))];
}
