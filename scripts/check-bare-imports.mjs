#!/usr/bin/env node
/**
 * scripts/check-bare-imports.mjs
 * 
 * Verify that src/ and viewer/ contain no bare imports (imports of Node built-ins or packages).
 * Only relative imports (./x, ../x) are allowed.
 * 
 * Exit code 0 if clean, 1 if violations found.
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const DIRS = ['src', 'viewer'];

// Match import statements: import { x } from 'MODULE_NAME'
// Also match: import x from 'MODULE_NAME'
const IMPORT_PATTERN = /import\s+(?:\{[^}]*\}|[^'"]+)\s+from\s+['"]([^'"]+)['"]/g;

let violations = [];

function checkFile(filePath) {
  if (!filePath.endsWith('.js')) return;

  const content = readFileSync(filePath, 'utf-8');
  let match;
  while ((match = IMPORT_PATTERN.exec(content)) !== null) {
    const moduleName = match[1];
    // Allow relative imports only (./ or ../)
    if (moduleName.startsWith('.')) {
      continue;
    }
    // Bare import detected
    violations.push({
      file: filePath,
      module: moduleName,
      line: content.substring(0, match.index).split('\n').length,
    });
  }
}

function walkDir(dirPath) {
  const entries = readdirSync(dirPath);
  for (const entry of entries) {
    const fullPath = join(dirPath, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      walkDir(fullPath);
    } else if (stat.isFile()) {
      checkFile(fullPath);
    }
  }
}

for (const dir of DIRS) {
  walkDir(dir);
}

if (violations.length > 0) {
  console.error(`\n❌ Found ${violations.length} bare import(s) in src/ or viewer/:\n`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}`);
    console.error(`    import from '${v.module}'`);
  }
  console.error('\nOnly relative imports (./x, ../x) are allowed in src/ and viewer/');
  process.exit(1);
}

console.log('✓ All imports in src/ and viewer/ are relative.');
process.exit(0);
