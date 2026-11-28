#!/usr/bin/env node

/**
 * check-test-only.mjs - Verify that test-only modules are not imported by shipped code
 * 
 * Rules:
 * - test/support/lowiter.js is imported only by test files
 * - test/support/lowiter.js is never imported by src/, viewer/ or index.html
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const testOnlyModules = ['test/support/lowiter.js'];
const shippedDirs = ['src/', 'viewer/'];

let hasErrors = false;

/**
 * Check if a file imports a test-only module
 */
function checkFile(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    for (const module of testOnlyModules) {
      const escapedModule = module.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:import|require)\\s*(?:\\(['\"]|['\"])${escapedModule}`, 'g');
      if (regex.test(content)) {
        return module;
      }
    }
  } catch (err) {
    console.error(`Error reading ${filePath}: ${err.message}`);
  }
  return null;
}

/**
 * Recursively check all files in a directory
 */
function checkDirectory(dirPath, extensions = ['.js', '.mjs', '.html']) {
  let errors = [];
  
  try {
    const entries = fs.readdirSync(dirPath);
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry);
      const stat = fs.statSync(fullPath);
      
      if (stat.isDirectory()) {
        if (!entry.startsWith('.') && entry !== 'node_modules') {
          errors = errors.concat(checkDirectory(fullPath, extensions));
        }
      } else if (extensions.some(ext => entry.endsWith(ext))) {
        const importedModule = checkFile(fullPath);
        if (importedModule) {
          errors.push(`${fullPath} imports test-only module: ${importedModule}`);
        }
      }
    }
  } catch (err) {
    console.error(`Error reading directory ${dirPath}: ${err.message}`);
  }
  
  return errors;
}

/**
 * Main check
 */
function main() {
  console.log('Checking for test-only module imports in shipped code...');
  
  const errors = [];
  
  // Check shipped directories
  for (const dir of shippedDirs) {
    const dirPath = path.join(root, dir);
    if (fs.existsSync(dirPath)) {
      errors.push(...checkDirectory(dirPath));
    }
  }
  
  // Check index.html in root
  const indexPath = path.join(root, 'index.html');
  if (fs.existsSync(indexPath)) {
    const importedModule = checkFile(indexPath);
    if (importedModule) {
      errors.push(`${indexPath} imports test-only module: ${importedModule}`);
    }
  }
  
  // Report results
  if (errors.length > 0) {
    console.error('❌ Found violations:');
    errors.forEach(err => console.error(`  ${err}`));
    process.exit(1);
  } else {
    console.log('✓ No test-only module imports found in shipped code');
    process.exit(0);
  }
}

main();
