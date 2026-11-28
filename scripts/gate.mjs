#!/usr/bin/env node

/**
 * gate.mjs - Cross-platform hook and test runner
 * Usage: node scripts/gate.mjs <name> [-- <command…>]
 */

import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const gateLogPath = path.join(root, '.kiro/gate-log.txt');

const command = process.argv[2];
const args = process.argv.slice(3);

// Map of commands to actual commands
const commands = {
  test: ['node', ['--test', 'test/**/*.test.js']],
  serve: ['npx', ['http-server', '-p', '8080', '.', '--gzip']],
  'build:viewer': ['node', ['scripts/build-viewer.mjs']],
  check: ['node', ['scripts/check-viewer-size.mjs']],
};

/**
 * Log a command execution to gate-log.txt
 */
function logExecution(name, exitCode, duration) {
  const timestamp = new Date().toISOString();
  const line = `${timestamp} | ${name} | exit=${exitCode} | ${duration}ms\n`;
  
  // Ensure .kiro directory exists
  const kiroDir = path.join(root, '.kiro');
  if (!fs.existsSync(kiroDir)) {
    fs.mkdirSync(kiroDir, { recursive: true });
  }
  
  try {
    fs.appendFileSync(gateLogPath, line);
  } catch (err) {
    console.error(`Failed to write gate log: ${err.message}`);
  }
}

/**
 * Execute a command
 */
function executeCommand(cmd, cmdArgs, name) {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const proc = spawn(cmd, cmdArgs, {
      cwd: root,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    proc.on('close', (code) => {
      const duration = Date.now() - startTime;
      logExecution(name, code, duration);
      resolve(code);
    });

    proc.on('error', (err) => {
      console.error(`Failed to execute ${name}: ${err.message}`);
      const duration = Date.now() - startTime;
      logExecution(name, 1, duration);
      resolve(1);
    });
  });
}

/**
 * Main entry point
 */
async function main() {
  if (!command) {
    console.error('Usage: node scripts/gate.mjs <name> [-- <command…>]');
    console.error('\nAvailable commands:');
    Object.keys(commands).forEach((cmd) => {
      console.error(`  ${cmd}`);
    });
    process.exit(1);
  }

  let cmd, cmdArgs;

  if (command === '--') {
    // Pass-through mode
    cmd = args[0];
    cmdArgs = args.slice(1);
  } else if (commands[command]) {
    [cmd, cmdArgs] = commands[command];
  } else {
    console.error(`Unknown command: ${command}`);
    console.error('\nAvailable commands:');
    Object.keys(commands).forEach((c) => {
      console.error(`  ${c}`);
    });
    process.exit(1);
  }

  const exitCode = await executeCommand(cmd, cmdArgs, command);
  process.exit(exitCode);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
