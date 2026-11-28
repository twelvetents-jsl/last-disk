/**
 * src/ui/seal.js - Passphrase sealing UI
 */

export function createSealUI() {
  return {
    getPassphrase: () => '',
    clearPassphrase: () => {},
    showError: (msg) => console.error(msg),
  };
}
