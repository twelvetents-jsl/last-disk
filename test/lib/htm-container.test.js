import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findContainerBase64, extractContainerFromHtm } from '../../src/lib/htm-container.js';
import { exportDisk } from '../../src/ui/export.js';
import { open } from '../../src/lib/crypto.js';
import { unpack } from '../../src/lib/container.js';

const B64 = Buffer.from(Uint8Array.from({ length: 300 }, (_, i) => (i * 7) & 0xff)).toString('base64');

test('finds the container in all three export forms', () => {
  const forms = [
    `<html><body><script>/* viewer */</script>
<!-- LDSK:data:application/octet-stream;base64,${B64} -->
</body></html>`,
    `<html><body><script type="application/octet-stream" id="ldsk">${B64.slice(0, 100)}
${B64.slice(100)}</script></body></html>`,
    `<html><body><!-- LDSK:${B64} --></body></html>`,
  ];
  for (const html of forms) assert.equal(findContainerBase64(html), B64);
  assert.equal(findContainerBase64('<html><body>nothing here</body></html>'), null);
});

// The Drill and "Open a disk" could not read exports in the current format
// ("Could not locate encrypted container in file.") although the page itself opened.
test('a disk exported today opens through the Drill path', async () => {
  const items = [{ name: 'note.txt', type: 'text', mimeType: 'text/plain', data: 'SAMPLE family plan' }];
  const { htm } = await exportDisk({ items, familyName: 'Sample Family', passphrase: 'pw for the drill test', labelMeta: {} });
  const container = extractContainerFromHtm(htm);
  assert.ok(container && container.length > 46);
  const { files } = await unpack(await open(container, 'pw for the drill test'));
  assert.equal(files.length, 1);
  assert.equal(files[0].name, 'note.txt');
});
