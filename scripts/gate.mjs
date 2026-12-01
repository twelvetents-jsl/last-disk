#!/usr/bin/env node

/**
 * gate.mjs - Cross-platform hook and test runner
 *
 * Two calling conventions:
 *
 *   node scripts/gate.mjs <name>
 *     Runs the named built-in command, logs the result to .kiro/gate-log.txt.
 *
 *   node scripts/gate.mjs <label> -- <command...>
 *     Runs <command...> through the shell under the given label, logs the
 *     result to .kiro/gate-log.txt, and exits with the command's exit code.
 *
 * The shell chain in <command...> is passed as a single string to the shell
 * (sh -c "...") so that && and || operators work as expected.
 */

import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const gateLogPath = process.env.GATE_LOG_PATH
  ? path.resolve(process.env.GATE_LOG_PATH)
  : path.join(root, '.kiro/gate-log.txt');

// ── Built-in named commands ───────────────────────────────────────────────

const BUILTIN = {
  test: { cmd: 'node', args: ['--test', 'test/**/*.test.js'] },
  serve: { cmd: 'npx', args: ['http-server', '-p', '8080', '.', '--gzip'] },
  'build:viewer': { cmd: 'node', args: ['scripts/build-viewer.mjs'] },
  check: { cmd: 'node', args: ['scripts/check-viewer-size.mjs'] },
};

// ── Logging ───────────────────────────────────────────────────────────────

function logRun(label, exitCode, durationMs) {
  const timestamp = new Date().toISOString();
  const line = `${timestamp} | ${label} | exit=${exitCode} | ${durationMs}ms\n`;

  const logDir = path.dirname(gateLogPath);
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  try {
    fs.appendFileSync(gateLogPath, line);
  } catch (err) {
    console.error(`Failed to write gate log: ${err.message}`);
  }
}

// ── Runner ────────────────────────────────────────────────────────────────

/**
 * Spawn a process and return its exit code.
 *
 * @param {string} cmd
 * @param {string[]} args
 * @param {{ shell?: boolean }} opts
 */
function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, {
      cwd: root,
      stdio: 'inherit',
      shell: opts.shell ?? (process.platform === 'win32'),
    });

    proc.on('close', (code) => resolve(code ?? 1));
    proc.on('error', (err) => {
      console.error(`Failed to start process: ${err.message}`);
      resolve(1);
    });
  });
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main() {
  const argv = process.argv.slice(2);

  if (argv.length === 0) {
    console.error('Usage:');
    console.error('  node scripts/gate.mjs <name>');
    console.error('  node scripts/gate.mjs <label> -- <command...>');
    console.error('\nBuilt-in names:');
    for (const name of Object.keys(BUILTIN)) {
      console.error(`  ${name}`);
    }
    process.exit(1);
  }

  const label = argv[0];

  // Detect "label -- command..." form
  const dashIdx = argv.indexOf('--');
  if (dashIdx !== -1) {
    // Everything after -- is the shell command (joined with spaces so && works)
    const shellTokens = argv.slice(dashIdx + 1);
    if (shellTokens.length === 0) {
      console.error('gate.mjs: nothing to run after --');
      process.exit(1);
    }

    const shellCommand = shellTokens.join(' ');
    const startTime = Date.now();
    const exitCode = await run('sh', ['-c', shellCommand], { shell: false });
    const duration = Date.now() - startTime;
    logRun(label, exitCode, duration);
    process.exit(exitCode);
    return;
  }

  // Built-in named command
  const builtin = BUILTIN[label];
  if (!builtin) {
    console.error(`gate.mjs: unknown command "${label}"`);
    console.error('\nBuilt-in names:', Object.keys(BUILTIN).join(', '));
    console.error('Or use: node scripts/gate.mjs <label> -- <command...>');
    process.exit(1);
  }

  const startTime = Date.now();
  const exitCode = await run(builtin.cmd, builtin.args);
  const duration = Date.now() - startTime;
  logRun(label, exitCode, duration);
  process.exit(exitCode);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
