/**
 * test/gate.test.js — Tests for scripts/gate.mjs
 *
 * Verifies:
 *   - Built-in commands work (check)
 *   - "<label> -- <command...>" form runs the command and logs to the gate log
 *   - Unknown built-in names exit non-zero
 *   - Logs carry the expected format
 *
 * The test sets GATE_LOG_PATH to a temporary file so it never writes to the
 * real .kiro/gate-log.txt.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'fs';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';

const execFileAsync = promisify(execFile);
const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const root = resolve(__dirname, '..');
const gate = join(root, 'scripts/gate.mjs');

// Create a temporary directory for this test run; destroyed at the end.
const tmpDir = mkdtempSync(join(tmpdir(), 'gate-test-'));
const tmpLog = join(tmpDir, 'gate-log.txt');

function runGate(...args) {
  return execFileAsync(process.execPath, [gate, ...args], {
    cwd: root,
    env: { ...process.env, GATE_LOG_PATH: tmpLog },
  }).catch(err => ({
    stdout: err.stdout || '',
    stderr: err.stderr || '',
    exitCode: err.code,
    failed: true,
  }));
}

/** Read all lines of the temporary gate log */
function readLogLines() {
  if (!existsSync(tmpLog)) return [];
  return readFileSync(tmpLog, 'utf8').trim().split('\n').filter(Boolean);
}

test('gate', async (t) => {
  // ── label -- command form ──────────────────────────────────────────────

  await t.test('<label> -- <command> runs and logs on success', async () => {
    // Use a unique label to identify the new line unambiguously
    const label = `test-label-${Date.now()}`;
    const result = await runGate(label, '--', 'node --version');

    // Should exit 0 (node --version succeeds)
    assert.ok(!result.failed, `Expected exit 0, got code=${result.exitCode}`);

    const lines = readLogLines();
    const matchingLine = lines.find(l => l.includes(`| ${label} |`));
    assert.ok(matchingLine, `Gate log should contain a line for label "${label}"`);
    assert.match(matchingLine, /exit=0 \| \d+ms/, 'Log line should have exit=0 and duration');
    assert.match(matchingLine, /\d{4}-\d{2}-\d{2}T/, 'Log line should have ISO timestamp');
  });

  await t.test('<label> -- <command> logs non-zero exit on failure', async () => {
    const label = `fail-label-${Date.now()}`;
    // Single shell string: node exits with code 7
    const result = await runGate(label, '--', 'node -e "process.exit(7)"');

    assert.strictEqual(result.exitCode, 7, 'Should propagate the command exit code');

    const lines = readLogLines();
    const matchingLine = lines.find(l => l.includes(`| ${label} |`));
    assert.ok(matchingLine, `Gate log should contain a line for label "${label}"`);
    assert.match(matchingLine, /exit=7 \| \d+ms/, 'Log line should have exit=7');
  });

  await t.test('<label> -- shell chain: && runs both commands on success', async () => {
    const label = `chain-ok-${Date.now()}`;
    // Both succeed, whole chain exits 0
    const result = await runGate(label, '--', 'node --version && node --version');

    assert.ok(!result.failed, `Expected exit 0, got code=${result.exitCode}`);

    const lines = readLogLines();
    const matchingLine = lines.find(l => l.includes(`| ${label} |`));
    assert.ok(matchingLine, `Gate log should contain a line for label "${label}"`);
    assert.match(matchingLine, /exit=0 \| \d+ms/, 'Chain should log exit=0');
  });

  await t.test('<label> -- shell chain stops on first failure with &&', async () => {
    const label = `chain-fail-${Date.now()}`;
    // First command fails, second should not run; whole chain exits non-zero
    const result = await runGate(label, '--',
      'node -e "process.exit(1)" && node -e "process.exit(0)"');

    assert.strictEqual(result.exitCode, 1, 'Chain should propagate first failure exit code');

    const lines = readLogLines();
    const matchingLine = lines.find(l => l.includes(`| ${label} |`));
    assert.ok(matchingLine, `Gate log should contain a line for label "${label}"`);
    assert.match(matchingLine, /exit=1 \| \d+ms/, 'Log line should show exit=1');
  });

  // ── Missing -- separator with unknown label ────────────────────────────

  await t.test('unknown built-in name without -- exits non-zero', async () => {
    const result = await runGate('no-such-command');

    assert.ok(result.failed, 'Should exit non-zero for unknown command');
    assert.ok(
      (result.stderr + result.stdout).includes('no-such-command'),
      'Error output should mention the bad command name'
    );
  });

  // ── Log line format ───────────────────────────────────────────────────

  await t.test('log line format is <ISO> | <label> | exit=<n> | <ms>ms', async () => {
    const label = `format-check-${Date.now()}`;
    await runGate(label, '--', 'node --version');

    const lines = readLogLines();
    const matchingLine = lines.find(l => l.includes(`| ${label} |`));
    assert.ok(matchingLine, 'Should find the log line');
    assert.match(
      matchingLine,
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z \| .+ \| exit=0 \| \d+ms$/,
      'Log line must match the documented format'
    );
  });

  // ── Built-in: check ───────────────────────────────────────────────────

  await t.test('built-in "check" runs and exits 0', async () => {
    const result = await runGate('check');
    assert.ok(!result.failed, `"check" should exit 0, got ${result.exitCode}`);
  });

  // ── Crypto-fs-properties hook form ────────────────────────────────────

  await t.test('"crypto-fs-properties -- npm test" form works like a hook would call it', async () => {
    // This is exactly the hook command pattern
    const label = `crypto-fs-properties`;
    const result = await runGate(label, '--', 'node --version');
    assert.ok(!result.failed, 'crypto-fs-properties hook form should exit 0');

    const lines = readLogLines();
    const matchingLine = lines.find(l => l.includes(`| ${label} |`));
    assert.ok(matchingLine, 'Should log with the crypto-fs-properties label');
  });

  // ── Cleanup ───────────────────────────────────────────────────────────

  t.after(() => {
    try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });
});
