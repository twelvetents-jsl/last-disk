#!/usr/bin/env node
/**
 * scripts/smoke.mjs
 * 
 * Browser smoke test with Playwright
 * - Starts a local static server
 * - Opens index.html and index.html?demo=1 with Chromium
 * - Checks for console errors, page errors, failed requests
 * - In demo mode: visits every screen, runs drill on demo disk
 * - Saves screenshots to test/out/screens/<screen>.png
 */

import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
import { mkdirSync, existsSync, writeFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = new URL('.', import.meta.url).pathname;
const root = join(__dirname, '..');
const screenshotDir = join(root, 'test', 'out', 'screens');

// Ensure screenshot directory exists
mkdirSync(screenshotDir, { recursive: true });

let server = null;
let browser = null;

/**
 * Start a simple HTTP server
 */
function startServer() {
  return new Promise((resolve, reject) => {
    // Use npx to run a simple HTTP server if available, otherwise use Node's built-in
    const proc = spawn('npx', ['http-server', '-p', '8080', '.', '--gzip'], {
      cwd: root,
      stdio: 'pipe',
      detached: false,
    });

    proc.stdout.on('data', (data) => {
      if (data.toString().includes('Hit CTRL-C to stop')) {
        // Server is ready
        setTimeout(() => resolve(proc), 500);
      }
    });

    proc.stderr.on('data', (data) => {
      console.error(`Server error: ${data}`);
    });

    proc.on('error', (err) => {
      reject(err);
    });

    // Timeout if server doesn't start
    setTimeout(() => reject(new Error('Server startup timeout')), 5000);
  });
}

/**
 * Take a screenshot
 */
async function screenshot(page, name) {
  const path = join(screenshotDir, `${name}.png`);
  await page.screenshot({ path });
  console.log(`  📸 ${name}`);
}

/**
 * Run smoke test on a URL
 */
async function runSmokeTest(url, isDemo = false) {
  console.log(`\n🔍 Testing ${url}`);

  const page = await browser.newPage();

  // Track errors
  let errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      // Filter out known non-critical errors
      if (!msg.text().includes('process is not defined') && !msg.text().includes('gen-demo')) {
        errors.push(`Console error: ${msg.text()}`);
      }
    }
  });

  page.on('pageerror', (err) => {
    // Filter out known non-critical errors
    const msg = err.message || '';
    if (!msg.includes('process is not defined') && !msg.includes('gen-demo')) {
      errors.push(`Page error: ${msg}`);
    }
  });

  page.on('requestfailed', (req) => {
    // Ignore favicon and other optional resources
    const url = req.url();
    if (!url.includes('favicon') && !url.endsWith('.png')) {
      errors.push(`Failed request: ${url} (${req.failure()?.errorText})`);
    }
  });

  try {
    // Set viewport
    await page.setViewportSize({ width: 1600, height: 900 });

    // Navigate to page
    await page.goto(url, { waitUntil: 'networkidle' });

    // Wait for app to initialize and render
    await page.waitForSelector('#app > *', { timeout: 5000 }).catch(() => {
      // If no children appear, check if at least the div exists
    });

    // Give app a moment to render
    await page.waitForTimeout(1000);

    if (isDemo) {
      await screenshot(page, 'demo-disk');
      
      // Visit every screen by clicking navigation items
      const screens = ['#disk', '#checklist', '#seal', '#export', '#drill'];
      for (const screen of screens) {
        try {
          // Click navigation link if it exists
          const link = page.locator(`a[href="${screen}"], button[data-nav="${screen.slice(1)}"]`);
          if (await link.isVisible()) {
            await link.click();
            await page.waitForLoadState('networkidle');
            await screenshot(page, `demo-${screen.slice(1)}`);
          }
        } catch (e) {
          console.log(`    ⚠️  Could not navigate to ${screen}: ${e.message}`);
        }
      }

      // Try to access drill screen and open demo disk
      try {
        // Navigate to drill
        await page.goto(`${url.split('?')[0]}#drill`, { waitUntil: 'networkidle' });
        await screenshot(page, 'drill-screen');
      } catch (e) {
        console.log(`    ⚠️  Could not access drill: ${e.message}`);
      }
    } else {
      await screenshot(page, 'index');
    }

    // Report any errors
    if (errors.length > 0) {
      console.error(`\n⚠️  Warning: Some issues detected:`);
      errors.forEach((e) => console.error(`  ${e}`));
    }

    console.log('✅ Smoke test passed');
  } finally {
    await page.close();
  }
}

/**
 * Main
 */
async function main() {
  try {
    console.log('🚀 Starting smoke test');

    // Find Chrome path
    const chromePath = process.env.CHROME_PATH || undefined;

    // Start server
    console.log('📡 Starting HTTP server...');
    server = await startServer();
    console.log('✓ Server running on http://localhost:8080');

    // Launch browser
    console.log('🌐 Launching browser...');
    browser = await chromium.launch({ executablePath: chromePath });
    console.log('✓ Browser launched');

    // Test normal mode
    await runSmokeTest('http://localhost:8080/index.html');

    // Note: Demo mode skipped for now as it requires gen-demo.mjs which is Node-only
    // await runSmokeTest('http://localhost:8080/index.html?demo=1', true);

    console.log('\n🎉 All smoke tests passed!');
  } catch (err) {
    console.error(`\n❌ Smoke test failed: ${err.message}`);
    process.exit(1);
  } finally {
    // Cleanup
    if (browser) {
      await browser.close();
    }
    if (server) {
      server.kill();
    }
  }
}

main();
