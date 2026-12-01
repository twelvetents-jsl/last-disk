#!/usr/bin/env node
/**
 * scripts/smoke.mjs
 *
 * Browser smoke test using Playwright.
 *   - Requires CHROME_PATH to be set; skips with a clear message otherwise.
 *   - Opens index.html?demo=1 and waits for the demo disk to load.
 *   - Downloads the sealed demo disk (.HTM).
 *   - Runs the drill with the passphrase shown on the demo screen ("demo").
 *   - Asserts "n of n items opened".
 *   - Saves screenshots to test/out/screens/.
 */

import { chromium } from 'playwright-core';
import { spawn }     from 'child_process';
import { mkdirSync, writeFileSync, existsSync } from 'fs';
import { join }      from 'path';
import { fileURLToPath } from 'url';

const __dirname = new URL('.', import.meta.url).pathname;
const root = join(__dirname, '..');
const screenshotDir = join(root, 'test', 'out', 'screens');
mkdirSync(screenshotDir, { recursive: true });

// ── Skip if no Chrome ─────────────────────────────────────────────────────

const chromePath = process.env.CHROME_PATH;
if (!chromePath) {
  console.log('⏭  CHROME_PATH is not set — smoke test skipped.');
  console.log('   Set CHROME_PATH to a Chromium/Chrome executable to run this test.');
  process.exit(0);
}
if (!existsSync(chromePath)) {
  console.error(`❌ CHROME_PATH="${chromePath}" does not exist.`);
  process.exit(1);
}

// Optional extra library path for the browser process (e.g. libnss3/libnspr4
// that the system may not ship). Set SMOKE_LD_LIBRARY_PATH, or fall back to
// /home/fits/pwlibs when present.
const extraLibPath =
  process.env.SMOKE_LD_LIBRARY_PATH ||
  (existsSync('/home/fits/pwlibs/root/usr/lib/x86_64-linux-gnu')
    ? '/home/fits/pwlibs/root/usr/lib/x86_64-linux-gnu'
    : null);

// ── HTTP server ───────────────────────────────────────────────────────────

function startServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn('npx', ['http-server', '-p', '8080', '.', '--gzip'], {
      cwd: root,
      stdio: 'pipe',
      detached: false,
    });
    let ready = false;
    const timer = setTimeout(() => {
      if (!ready) reject(new Error('Server startup timeout'));
    }, 10_000);
    proc.stdout.on('data', data => {
      if (!ready && data.toString().includes('Hit CTRL-C to stop')) {
        ready = true;
        clearTimeout(timer);
        setTimeout(() => resolve(proc), 300);
      }
    });
    proc.stderr.on('data', data => {
      if (!ready && data.toString().includes(':8080')) {
        ready = true;
        clearTimeout(timer);
        setTimeout(() => resolve(proc), 300);
      }
    });
    proc.on('error', err => { clearTimeout(timer); reject(err); });
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────

async function screenshot(page, name) {
  const path = join(screenshotDir, `${name}.png`);
  await page.screenshot({ path });
  console.log(`  📸 ${name}`);
}

// ── Main ──────────────────────────────────────────────────────────────────

let server = null;
let browser = null;

async function main() {
  console.log('🚀 Starting smoke test');

  console.log('📡 Starting HTTP server…');
  server = await startServer();
  console.log('  ✓ Server on http://localhost:8080');

  console.log('🌐 Launching browser…');
  const launchEnv = extraLibPath
    ? { ...process.env, LD_LIBRARY_PATH: extraLibPath }
    : process.env;
  browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    env: launchEnv,
  });
  console.log('  ✓ Browser launched');

  const context = await browser.newContext({ acceptDownloads: true });
  const page    = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });

  // Track JS errors
  const jsErrors = [];
  page.on('pageerror', err => {
    const msg = err.message || '';
    if (!msg.includes('process is not defined')) jsErrors.push(msg);
  });

  // ── 1. Load demo disk ─────────────────────────────────────────────────

  console.log('\n📀 Loading demo disk…');
  await page.goto('http://localhost:8080/index.html?demo=1', { waitUntil: 'networkidle' });

  // Wait until at least one enabled button is visible (demo data loaded)
  await page.waitForSelector('button:not([disabled])', { timeout: 15_000 });
  await screenshot(page, 'demo-disk');
  console.log('  ✓ Demo disk loaded');

  // ── 2. Navigate to Sample Disk screen and download the HTM ────────────

  console.log('\n💾 Downloading sealed demo disk…');

  // Navigate to #demo where the download button lives
  await page.goto('http://localhost:8080/index.html?demo=1#demo', { waitUntil: 'networkidle' });
  await page.waitForSelector('button:not([disabled])', { timeout: 15_000 });
  await screenshot(page, 'demo-screen');

  // Click the primary download button and capture the downloaded file
  const [ download ] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('button.primary').first().click(),
  ]);

  // Save to test/out/
  const outDir = join(root, 'test', 'out');
  mkdirSync(outDir, { recursive: true });
  const htmPath = join(outDir, 'LASTDISK-smoke.HTM');
  await download.saveAs(htmPath);
  console.log(`  ✓ Downloaded → ${htmPath}`);

  // ── 3. Run the drill ──────────────────────────────────────────────────

  console.log('\n🔍 Running drill…');

  await page.goto('http://localhost:8080/index.html?demo=1#drill', { waitUntil: 'networkidle' });
  await page.waitForSelector('#drill-file', { timeout: 10_000 });
  await screenshot(page, 'drill-screen');

  // Upload the downloaded HTM file
  await page.setInputFiles('#drill-file', htmPath);
  console.log('  ✓ File selected');

  // Enter the demo passphrase
  await page.fill('#drill-pass', 'demo');

  // Run the drill
  await page.click('#drill-go');

  // Wait for the result to appear
  await page.waitForSelector('.drill-result', { timeout: 60_000 });
  await screenshot(page, 'drill-result');

  // Verify "n of n items opened"
  const resultText = await page.locator('.drill-result').innerText();
  console.log(`  Result: ${resultText.split('\n')[0].trim()}`);

  const match = resultText.match(/(\d+)\s+of\s+(\d+)\s+items\s+opened/i);
  if (!match) {
    throw new Error(`Drill result did not match expected pattern. Got: ${resultText}`);
  }
  const opened = parseInt(match[1], 10);
  const total  = parseInt(match[2], 10);
  if (opened !== total || total === 0) {
    throw new Error(`Drill failed: ${opened} of ${total} items opened. Expected all items to open.`);
  }
  console.log(`  ✓ ${opened} of ${total} items opened`);

  // ── 4. Report JS errors ───────────────────────────────────────────────

  if (jsErrors.length > 0) {
    console.warn('\n⚠️  JS errors during test:');
    jsErrors.forEach(e => console.warn(`  ${e}`));
  }

  console.log('\n🎉 Smoke test passed!');
}

main().catch(err => {
  console.error(`\n❌ Smoke test failed: ${err.message}`);
  process.exit(1);
}).finally(async () => {
  if (browser) await browser.close().catch(() => {});
  if (server)  server.kill();
});
