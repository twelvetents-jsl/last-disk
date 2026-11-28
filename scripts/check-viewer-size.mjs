#!/usr/bin/env node

/**
 * check-viewer-size.mjs - Verify viewer stays under 24 KB
 * 
 * The viewer must be small enough to fit in every export while still having
 * room for user content on the 1.44 MB floppy.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const MAX_VIEWER_BYTES = 24 * 1024; // 24 KB

async function checkSize() {
  const viewerJsPath = path.join(root, 'viewer', 'viewer.js');
  const viewerHtmlPath = path.join(root, 'viewer', 'viewer.html');

  if (!fs.existsSync(viewerJsPath)) {
    console.error(`Error: ${viewerJsPath} not found`);
    process.exit(1);
  }

  if (!fs.existsSync(viewerHtmlPath)) {
    console.error(`Error: ${viewerHtmlPath} not found`);
    process.exit(1);
  }

  // Read files
  const jsContent = fs.readFileSync(viewerJsPath, 'utf-8');
  const htmlContent = fs.readFileSync(viewerHtmlPath, 'utf-8');

  // Calculate size (JS embedded in HTML)
  const combined = htmlContent.replace(
    /<script>\s*\/\/ Will be replaced with actual viewer\.js code during build.*?<\/script>/s,
    `<script>\n${jsContent}\n</script>`
  );

  const bytes = new TextEncoder().encode(combined).length;

  console.log(`Viewer size: ${bytes} bytes (${(bytes / 1024).toFixed(2)} KB)`);
  console.log(`Limit: ${MAX_VIEWER_BYTES} bytes (24 KB)`);

  if (bytes > MAX_VIEWER_BYTES) {
    console.error(
      `✗ FAIL: Viewer exceeds 24 KB limit by ${bytes - MAX_VIEWER_BYTES} bytes`
    );
    process.exit(1);
  } else {
    const remaining = MAX_VIEWER_BYTES - bytes;
    console.log(`✓ PASS: ${remaining} bytes remaining (${(remaining / 1024).toFixed(2)} KB)`);
    process.exit(0);
  }
}

checkSize().catch(err => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
