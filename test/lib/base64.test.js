import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bytesToBase64 } from '../../src/lib/base64.js';

// Exported disks are 100-250 KB. Chunked btoa() used to put '=' padding inside the
// string, which Node's decoder accepts but a browser's atob() rejects.
test('bytesToBase64 pads only at the end, so a browser atob() accepts it', () => {
  for (const n of [0, 1, 2, 3, 24575, 24576, 24577, 32768, 65536, 100001, 250000]) {
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = (i * 131 + 7) & 0xff;
    const b64 = bytesToBase64(bytes);
    assert.match(b64, /^[A-Za-z0-9+/]*={0,2}$/, `size ${n}`);
    assert.equal(b64.length % 4, 0);
    assert.equal(atob(b64).length, n);
    assert.deepEqual(new Uint8Array(Buffer.from(b64, 'base64')), bytes);
  }
});
