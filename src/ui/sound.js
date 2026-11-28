/**
 * src/ui/sound.js — Optional synthesised floppy-drive sounds
 *
 * Off by default.  Never autoplays.
 * Uses the Web Audio API to synthesise seek and click sounds.
 */

let _enabled = false;
let _ctx = null;

export function isSoundEnabled() { return _enabled; }

export function setSoundEnabled(on) {
  _enabled = !!on;
  if (on && !_ctx) {
    try { _ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch {}
  }
}

function ensureCtx() {
  if (!_ctx) {
    try { _ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch {}
  }
  return _ctx;
}

/** Floppy drive seek — a short rattling burst */
export function playSeek() {
  if (!_enabled) return;
  const ctx = ensureCtx();
  if (!ctx) return;
  const buf = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length * 0.3));
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const gain = ctx.createGain();
  gain.gain.value = 0.25;
  src.connect(gain).connect(ctx.destination);
  src.start();
}

/** Short mechanical click */
export function playClick() {
  if (!_enabled) return;
  const ctx = ensureCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  osc.type = 'square';
  osc.frequency.setValueAtTime(220, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(80, ctx.currentTime + 0.03);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.15, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.04);
}
