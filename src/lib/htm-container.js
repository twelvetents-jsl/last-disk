/**
 * src/lib/htm-container.js — find the sealed LDSK container inside an exported LASTDISK.HTM.
 *
 * Exports from 1 December 2026 keep it in a comment just before </body>:
 *   <!-- LDSK:data:application/octet-stream;base64,BASE64 -->
 * Earlier exports used <script type="application/octet-stream" id="ldsk">BASE64</script>
 * or <!-- LDSK:BASE64 -->. The Drill and "Open a disk" read all three, so every disk
 * the app has ever exported still opens.
 */
const FORMS = [
  /<!--\s*LDSK:data:application\/octet-stream;base64,([A-Za-z0-9+/=]+)\s*-->/,
  /<script[^>]+id="ldsk"[^>]*>([A-Za-z0-9+/=\s]+)<\/script>/i,
  /<!--\s*LDSK:([A-Za-z0-9+/=]+)\s*-->/,
];

/** @param {string} html @returns {string|null} the container's base64, without whitespace */
export function findContainerBase64(html) {
  for (const re of FORMS) {
    const m = html.match(re);
    if (m) return m[1].replace(/\s/g, '');
  }
  return null;
}

/** @param {string} b64 @returns {Uint8Array} (atob is strict: padding only at the end) */
export function base64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** @param {Uint8Array|string} htm @returns {Uint8Array|null} the sealed LDSK bytes */
export function extractContainerFromHtm(htm) {
  const html = typeof htm === 'string' ? htm : new TextDecoder().decode(htm);
  const b64 = findContainerBase64(html);
  return b64 ? base64ToBytes(b64) : null;
}
