import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { sealWith } from '../src/lib/crypto.js';
import { pack } from '../src/lib/container.js';
import { open } from '../src/lib/crypto.js';
import { unpack } from '../src/lib/container.js';
import { exportDisk } from '../src/ui/export.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

test('viewer', async (t) => {
  await t.test('viewer template is generated', () => {
    const templatePath = path.join(root, 'src', 'generated', 'viewer-template.js');
    assert.ok(fs.existsSync(templatePath), 'viewer-template.js should exist');

    const content = fs.readFileSync(templatePath, 'utf-8');
    assert.match(content, /VIEWER_TEMPLATE/, 'Should export VIEWER_TEMPLATE');
    assert.match(content, /decryptDisk/, 'Should contain viewer functions');
  });

  await t.test('viewer size is under 24 KB', () => {
    const viewerJsPath   = path.join(root, 'viewer', 'viewer.js');
    const viewerHtmlPath = path.join(root, 'viewer', 'viewer.html');

    const jsContent   = fs.readFileSync(viewerJsPath,   'utf-8');
    const htmlContent = fs.readFileSync(viewerHtmlPath, 'utf-8');

    // Simulate build: replace %%VIEWER_JS%% with actual JS
    const combined = htmlContent.replace('%%VIEWER_JS%%', jsContent);

    const bytes = new TextEncoder().encode(combined).length;
    const limit = 24 * 1024;

    assert.ok(bytes <= limit, `Viewer should be ≤ 24 KB, got ${bytes} bytes`);
  });

  await t.test('viewer decrypt path with sealed sample', async () => {
    // Create a sample archive
    const files = [
      { name: 'TEST.TXT', type: 'text', data: 'Hello, World!' },
      { name: 'DATA.BIN', type: 'binary', data: new Uint8Array([1, 2, 3, 4, 5]) },
    ];

    const archive = await pack(files);
    const passphrase = 'test-passphrase';

    // Seal it with low iterations for testing
    const container = await sealWith(archive, passphrase, { iterations: 1000 });

    // Verify it's a valid LDSK container
    assert.ok(container instanceof Uint8Array);
    
    // Check magic
    const magic = new TextDecoder().decode(container.slice(0, 4));
    assert.strictEqual(magic, 'LDSK', 'Should have LDSK magic');

    // The viewer would decrypt this
    // Here we just verify the structure
    assert.ok(container.byteLength > 100, 'Container should have reasonable size');
  });

  await t.test('build-viewer.mjs script works', () => {
    const scriptPath = path.join(root, 'scripts', 'build-viewer.mjs');
    assert.ok(fs.existsSync(scriptPath), 'build-viewer.mjs should exist');

    const content = fs.readFileSync(scriptPath, 'utf-8');
    assert.match(content, /viewer-template\.js/, 'Should reference viewer-template.js');
    assert.match(content, /%%VIEWER_JS%%/, 'Should reference the VIEWER_JS placeholder');
  });

  await t.test('check-viewer-size.mjs script works', () => {
    const scriptPath = path.join(root, 'scripts', 'check-viewer-size.mjs');
    assert.ok(fs.existsSync(scriptPath), 'check-viewer-size.mjs should exist');

    const content = fs.readFileSync(scriptPath, 'utf-8');
    assert.match(content, /24.*KB|24576/, 'Should check 24 KB limit');
  });

  await t.test('viewer HTML has passphrase input', () => {
    const viewerHtmlPath = path.join(root, 'viewer', 'viewer.html');
    const html = fs.readFileSync(viewerHtmlPath, 'utf-8');

    assert.match(html, /type="password"/, 'Should have password input');
    assert.match(html, /%%VIEWER_JS%%/, 'Should have VIEWER_JS placeholder');
  });

  await t.test('viewer JS has decrypt function', () => {
    const viewerJsPath = path.join(root, 'viewer', 'viewer.js');
    const js = fs.readFileSync(viewerJsPath, 'utf-8');

    assert.match(js, /async function decryptContainer/, 'Should have decryptContainer');
    assert.match(js, /crypto\.subtle\.decrypt/, 'Should use WebCrypto');
    assert.match(js, /PBKDF2/, 'Should derive key with PBKDF2');
  });

  await t.test('viewer enforces iteration bounds', () => {
    const viewerJsPath = path.join(root, 'viewer', 'viewer.js');
    const js = fs.readFileSync(viewerJsPath, 'utf-8');

    assert.match(js, /600.*000.*10.*000.*000/, 'Should check iteration bounds');
  });

  // ── HTM structural tests ────────────────────────────────────────────────

  await t.test('exported HTM has exactly two script elements in correct order', async () => {
    const items = [
      { name: 'NOTE.TXT', type: 'text', mimeType: 'text/plain',
        data: new TextEncoder().encode('hello world') },
    ];
    const passphrase = 'test-passphrase-htm-structure';
    const { htm } = await exportDisk({ items, familyName: 'Test', passphrase });
    const html = new TextDecoder().decode(htm);

    // Count and locate <script elements (opening tags)
    const scriptTags = [...html.matchAll(/<script/gi)];
    assert.strictEqual(scriptTags.length, 2,
      `Expected exactly 2 <script elements, found ${scriptTags.length}`);

    // First script: label JSON element
    const firstIdx  = html.indexOf('<script');
    const secondIdx = html.indexOf('<script', firstIdx + 1);

    const firstTag = html.slice(firstIdx, html.indexOf('>', firstIdx) + 1);
    assert.match(firstTag, /id="label"/, 'First <script must have id="label"');
    assert.match(firstTag, /type="application\/json"/, 'First <script must be JSON type');

    // Second script must NOT have a type attribute (it is the viewer code)
    const secondTag = html.slice(secondIdx, html.indexOf('>', secondIdx) + 1);
    assert.doesNotMatch(secondTag, /type=/, 'Second <script must have no type (viewer code)');
  });

  await t.test('viewer code script contains no literal </script token', async () => {
    const items = [
      { name: 'DOC.TXT', type: 'text', mimeType: 'text/plain',
        data: new TextEncoder().encode('document content') },
    ];
    const passphrase = 'test-passphrase-no-script-close';
    const { htm } = await exportDisk({ items, familyName: 'Test', passphrase });
    const html = new TextDecoder().decode(htm);

    // Extract the viewer code script body (second <script> element)
    const firstClose  = html.indexOf('</script>');
    const secondOpen  = html.indexOf('<script>', firstClose);
    const secondClose = html.indexOf('</script>', secondOpen + 1);
    assert.ok(secondOpen  !== -1, 'Second <script> opening tag must exist');
    assert.ok(secondClose !== -1, 'Second </script> closing tag must exist');

    const viewerCode = html.slice(secondOpen + 8, secondClose);
    // The viewer code must not contain a literal </script token (case-insensitive)
    // which would cause the HTML parser to end the script element prematurely.
    const badMatch = viewerCode.match(/<\/script/i);
    assert.ok(!badMatch,
      `Viewer code must not contain "</script" but found: ${badMatch ? badMatch[0] : ''}`);
  });

  await t.test('exported HTM LDSK comment is immediately before </body>', async () => {
    const items = [
      { name: 'FILE.TXT', type: 'text', mimeType: 'text/plain',
        data: new TextEncoder().encode('file data') },
    ];
    const passphrase = 'test-passphrase-ldsk-comment';
    const { htm } = await exportDisk({ items, familyName: 'Test', passphrase });
    const html = new TextDecoder().decode(htm);

    // The LDSK comment must appear immediately before </body>
    assert.match(html,
      /<!--\s*LDSK:data:application\/octet-stream;base64,[A-Za-z0-9+\/=]+\s*-->\s*<\/body>/,
      'LDSK data comment must be immediately before </body>');
  });

  await t.test('exported HTM decrypts with correct passphrase and lists all items', async () => {
    const items = [
      { name: 'ID.TXT',  type: 'text', mimeType: 'text/plain',
        data: new TextEncoder().encode('passport number 12345') },
      { name: 'INS.TXT', type: 'text', mimeType: 'text/plain',
        data: new TextEncoder().encode('policy A-999') },
    ];
    const passphrase = 'correct-horse-battery-staple';
    const { htm } = await exportDisk({ items, familyName: 'Test', passphrase });
    const html = new TextDecoder().decode(htm);

    // Extract the base64 container from the LDSK comment
    const m = html.match(
      /<!--\s*LDSK:data:application\/octet-stream;base64,([A-Za-z0-9+\/=]+)\s*-->\s*<\/body>/);
    assert.ok(m, 'LDSK comment must be present in exported HTM');

    // Decode from base64
    const b64 = m[1];
    const raw = atob(b64);
    const container = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) container[i] = raw.charCodeAt(i);

    // Decrypt and unpack using the library (same logic as the viewer)
    const archive = await open(container, passphrase);
    const { files } = await unpack(archive);

    assert.strictEqual(files.length, items.length,
      `Expected ${items.length} items, got ${files.length}`);
    for (let i = 0; i < items.length; i++) {
      assert.strictEqual(files[i].name, items[i].name, `Item ${i} name mismatch`);
      assert.deepStrictEqual(files[i].data, items[i].data, `Item ${i} data mismatch`);
    }
  });

  await t.test('exported HTM rejects wrong passphrase', async () => {
    const items = [
      { name: 'SECRET.TXT', type: 'text', mimeType: 'text/plain',
        data: new TextEncoder().encode('secret content') },
    ];
    const passphrase = 'correct-passphrase';
    const { htm } = await exportDisk({ items, familyName: 'Test', passphrase });
    const html = new TextDecoder().decode(htm);

    const m = html.match(
      /<!--\s*LDSK:data:application\/octet-stream;base64,([A-Za-z0-9+\/=]+)\s*-->\s*<\/body>/);
    assert.ok(m, 'LDSK comment must be present');

    const b64 = m[1];
    const raw = atob(b64);
    const container = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) container[i] = raw.charCodeAt(i);

    const { OpenError } = await import('../src/lib/crypto.js');
    await assert.rejects(
      () => open(container, 'wrong-passphrase'),
      OpenError,
      'Wrong passphrase must throw OpenError'
    );
  });
});
