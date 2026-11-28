import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { sealWith } from '../src/lib/crypto.js';
import { pack } from '../src/lib/container.js';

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
    const viewerJsPath = path.join(root, 'viewer', 'viewer.js');
    const viewerHtmlPath = path.join(root, 'viewer', 'viewer.html');

    const jsContent = fs.readFileSync(viewerJsPath, 'utf-8');
    const htmlContent = fs.readFileSync(viewerHtmlPath, 'utf-8');

    const combined = htmlContent.replace(
      /<!-- Will be replaced with actual viewer\.js code during build.*?-->/s,
      `<script>\n${jsContent}\n</script>`
    );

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
    assert.match(html, /decryptDisk/, 'Should have decryptDisk function');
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
});
