/**
 * src/ui/sound.js - Optional floppy drive sounds
 * 
 * Turned off by default.
 */

let soundEnabled = false;

export function setSoundEnabled(enabled) {
  soundEnabled = enabled;
}

export function playDriveSound() {
  if (!soundEnabled) return;
  // Would play floppy drive sound
}
