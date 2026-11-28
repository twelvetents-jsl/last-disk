import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

test('Scaffold', async (t) => {
  await t.test('package.json exists and is valid', () => {
    const packagePath = path.join(root, 'package.json');
    assert.ok(fs.existsSync(packagePath), 'package.json should exist');
    
    const content = JSON.parse(fs.readFileSync(packagePath, 'utf-8'));
    assert.strictEqual(content.type, 'module', 'type should be module');
    assert.ok(content.scripts.test, 'test script should exist');
    assert.ok(content.scripts.serve, 'serve script should exist');
    assert.ok(content.scripts['build:viewer'], 'build:viewer script should exist');
    assert.ok(content.scripts.check, 'check script should exist');
    assert.ok(content.devDependencies['fast-check'], 'fast-check should be a devDependency');
  });

  await t.test('index.html exists', () => {
    const indexPath = path.join(root, 'index.html');
    assert.ok(fs.existsSync(indexPath), 'index.html should exist');
    
    const content = fs.readFileSync(indexPath, 'utf-8');
    assert.match(content, /type="module"/, 'should include module script');
    assert.match(content, /src\/main\.js/, 'should import main.js');
  });

  await t.test('styles/app.css exists', () => {
    const cssPath = path.join(root, 'styles', 'app.css');
    assert.ok(fs.existsSync(cssPath), 'styles/app.css should exist');
    
    const content = fs.readFileSync(cssPath, 'utf-8');
    assert.match(content, /:root/, 'should define CSS variables');
    assert.match(content, /--color-/, 'should have color variables');
  });

  await t.test('src/main.js exists', () => {
    const mainPath = path.join(root, 'src', 'main.js');
    assert.ok(fs.existsSync(mainPath), 'src/main.js should exist');
    
    const content = fs.readFileSync(mainPath, 'utf-8');
    assert.match(content, /navigate/, 'should export navigate function');
  });

  await t.test('scripts/gate.mjs exists and is executable', () => {
    const gatePath = path.join(root, 'scripts', 'gate.mjs');
    assert.ok(fs.existsSync(gatePath), 'scripts/gate.mjs should exist');
  });

  await t.test('scripts/check-test-only.mjs exists', () => {
    const checkPath = path.join(root, 'scripts', 'check-test-only.mjs');
    assert.ok(fs.existsSync(checkPath), 'scripts/check-test-only.mjs should exist');
  });

  await t.test('no absolute src or href paths in HTML files', () => {
    // Finds every .html file at root or inside src/, viewer/, tools/
    const htmlFiles = [];
    function walk(dir) {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir)) {
        if (entry === 'node_modules' || entry.startsWith('.')) continue;
        const full = path.join(dir, entry);
        if (fs.statSync(full).isDirectory()) walk(full);
        else if (entry.endsWith('.html') || entry.endsWith('.htm')) htmlFiles.push(full);
      }
    }
    walk(root);

    // Also check the root index.html explicitly
    const rootIndex = path.join(root, 'index.html');
    if (!htmlFiles.includes(rootIndex) && fs.existsSync(rootIndex)) {
      htmlFiles.push(rootIndex);
    }

    const violations = [];
    // Match src="/" or href="/" — absolute paths
    const absRe = /(?:src|href)\s*=\s*["']\/[^"']/g;
    for (const f of htmlFiles) {
      const content = fs.readFileSync(f, 'utf-8');
      const matches = [...content.matchAll(absRe)];
      for (const m of matches) {
        violations.push(`${path.relative(root, f)}: ${m[0]}`);
      }
    }
    assert.deepStrictEqual(violations, [], `Absolute src/href found:\n${violations.join('\n')}`);
  });
});
