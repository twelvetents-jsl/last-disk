/**
 * src/ui/seal.js — Passphrase entry, strength meter, seal/unseal, write-protect tab animation
 *
 * Rules (security.md):
 *  - Passphrase entered twice on first setup, once to unseal.
 *  - Strength estimate shown (advisory); never blocks ≥12 chars.
 *  - No-recovery notice shown in plain words.
 *  - On failed open: "Wrong passphrase or damaged disk." — nothing else.
 *  - Passphrase cleared from input after use.
 *  - Tab animation uses CSS; under reduced motion it is instant.
 */

import { estimateEntropy, strengthEmoji, strengthColor } from '../lib/strength.js';
import { getState, updateMeta, unlock, lock, isUnlocked, diskExists, subscribe } from '../store.js';
import { playSeek, playClick } from './sound.js';
import { navigate } from '../main.js';

const RECOVERY_NOTICE = `There is no recovery. If you forget the passphrase, the disk cannot be
opened by anyone, including us.`;

// ── Helpers ───────────────────────────────────────────────────────────────

function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

function clearInput(el) {
  if (el) { el.value = ''; }
}

// ── Strength meter ────────────────────────────────────────────────────────

function buildStrengthMeter(input, meterEl, labelEl) {
  input.addEventListener('input', () => {
    const { bits, score, feedback } = estimateEntropy(input.value);
    const pct = Math.min(100, (bits / 100) * 100);
    meterEl.value = pct;
    meterEl.setAttribute('aria-valuenow', Math.round(pct));
    const color = strengthColor(score);
    meterEl.style.accentColor = color;
    labelEl.textContent = `${strengthEmoji(score)} ${feedback}`;
    labelEl.style.color = color;
  });
}

// ── Write-protect tab animation ───────────────────────────────────────────

function animateTab(tabEl, sealed) {
  tabEl.classList.remove('tab--sealing', 'tab--unsealing');
  void tabEl.offsetWidth; // force reflow
  tabEl.classList.add(sealed ? 'tab--sealing' : 'tab--unsealing');
  tabEl.setAttribute('aria-label', sealed ? 'Write-protected' : 'Unsealed');
  tabEl.textContent = sealed ? '🔒' : '🔓';
}

// ── Mount ─────────────────────────────────────────────────────────────────

export async function mountSeal(container) {
  container.innerHTML = '';

  if (!document.getElementById('seal-css')) {
    const s = document.createElement('style');
    s.id = 'seal-css';
    s.textContent = `
.seal-wrap { max-width:480px;margin:0 auto;display:flex;flex-direction:column;gap:var(--space-md); }
.seal-panel { background:var(--color-surface);border:1px solid var(--color-border);border-radius:.5rem;padding:var(--space-lg); }
.seal-panel h2 { margin-top:0; }
.seal-row { display:flex;flex-direction:column;gap:.3rem;margin-bottom:.75rem; }
.seal-row label { font-weight:600;font-size:.9rem; }
.seal-row input[type=password] { padding:.5rem;border:1px solid var(--color-border);border-radius:.25rem;font-size:1rem;width:100%; }
.seal-strength { display:flex;align-items:center;gap:.5rem;flex-wrap:wrap; }
.seal-strength meter { flex:1;height:12px; }
.seal-strength-label { font-size:.85rem; }
.seal-notice {
  background:#fff8e1;border:1px solid #f0c040;border-radius:.25rem;
  padding:.75rem;font-size:.9rem;line-height:1.5;white-space:pre-line;
}
.seal-notice strong { display:block;margin-bottom:.25rem; }
.seal-error { color:var(--color-error);font-size:.9rem;min-height:1.2rem; }
.seal-actions { display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.5rem; }
.seal-actions button { flex:1;min-width:120px; }
.write-protect-tab {
  display:inline-block;font-size:2rem;text-align:center;
  transition:transform .4s ease, opacity .2s;
}
.write-protect-tab.tab--sealing { animation:slide-seal .4s forwards; }
.write-protect-tab.tab--unsealing { animation:slide-unseal .4s forwards; }
@keyframes slide-seal   { from{transform:translateX(0)} to{transform:translateX(2rem)} }
@keyframes slide-unseal { from{transform:translateX(2rem)} to{transform:translateX(0)} }
@media (prefers-reduced-motion:reduce) {
  .write-protect-tab,.write-protect-tab.tab--sealing,.write-protect-tab.tab--unsealing {
    animation:none;transition:none;
  }
}
.seal-status { font-size:.9rem;color:var(--color-text-secondary); }
    `;
    document.head.appendChild(s);
  }

  const exists = await diskExists();
  const unlocked = isUnlocked();
  const state = await getState();
  const sealed = state.meta.sealed;

  const wrap = document.createElement('div');
  wrap.className = 'seal-wrap';

  // Write-protect tab visual
  const tabWrap = document.createElement('div');
  tabWrap.style.cssText = 'text-align:center;padding:.5rem 0;';
  const tabEl = document.createElement('span');
  tabEl.className = 'write-protect-tab';
  tabEl.setAttribute('role', 'img');
  tabEl.setAttribute('aria-label', sealed ? 'Write-protected' : 'Unsealed');
  tabEl.textContent = sealed ? '🔒' : '🔓';
  tabWrap.appendChild(tabEl);
  wrap.appendChild(tabWrap);

  const panel = document.createElement('div');
  panel.className = 'seal-panel';

  const errorEl = document.createElement('div');
  errorEl.className = 'seal-error';
  errorEl.setAttribute('role', 'alert');
  errorEl.setAttribute('aria-live', 'assertive');

  if (!exists || !unlocked) {
    // ── First insert or reload: show passphrase entry ──────────────────

    const isNew = !exists;

    panel.innerHTML = `
      <h2>${isNew ? 'Insert a new disk' : 'Unlock disk'}</h2>

      ${isNew ? `
        <div class="seal-row">
          <label for="disk-label">Disk label (family name)</label>
          <input id="disk-label" type="text" placeholder="e.g. Kim family" maxlength="40">
        </div>` : ''}

      <div class="seal-row">
        <label for="pass1">Passphrase</label>
        <input id="pass1" type="password" autocomplete="${isNew ? 'new-password' : 'current-password'}" spellcheck="false">
      </div>

      ${isNew ? `
        <div class="seal-row">
          <label for="pass2">Passphrase again</label>
          <input id="pass2" type="password" autocomplete="new-password" spellcheck="false">
        </div>` : ''}

      <div class="seal-strength" aria-live="polite">
        <meter id="strength-meter" min="0" max="100" value="0"
          role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"
          aria-label="Passphrase strength"></meter>
        <span class="seal-strength-label" id="strength-label"></span>
      </div>

      <div class="seal-notice">
        <strong>⚠ No recovery</strong>${RECOVERY_NOTICE}
      </div>
    `;
    panel.appendChild(errorEl);

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'seal-actions';

    const btnGo = document.createElement('button');
    btnGo.className = 'primary';
    btnGo.textContent = isNew ? 'Create disk' : 'Unlock';
    actionsDiv.appendChild(btnGo);

    panel.appendChild(actionsDiv);

    const pass1 = panel.querySelector('#pass1');
    const pass2 = panel.querySelector('#pass2');
    const meter = panel.querySelector('#strength-meter');
    const label = panel.querySelector('#strength-label');
    buildStrengthMeter(pass1, meter, label);

    btnGo.addEventListener('click', async () => {
      errorEl.textContent = '';
      const p = pass1.value;
      if (!p) { errorEl.textContent = 'Enter a passphrase.'; return; }
      if (isNew) {
        if (p !== pass2.value) {
          errorEl.textContent = 'Passphrases do not match.';
          clearInput(pass2);
          return;
        }
        const diskLabel = panel.querySelector('#disk-label')?.value.trim() || '';
        playSeek();
        try {
          await unlock(p);
          await updateMeta({ label: diskLabel, sealed: false });
          clearInput(pass1); clearInput(pass2);
          playClick();
          navigate('disk');
        } catch (err) {
          errorEl.textContent = err.message || 'Could not create disk.';
          clearInput(pass1); clearInput(pass2);
        }
      } else {
        playSeek();
        try {
          await unlock(p);
          clearInput(pass1);
          playClick();
          navigate('disk');
        } catch {
          errorEl.textContent = 'Wrong passphrase or damaged disk.';
          clearInput(pass1);
        }
      }
    });

    // Enter key
    [pass1, pass2].filter(Boolean).forEach(inp =>
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') btnGo.click(); })
    );

    pass1.focus();

  } else if (!sealed) {
    // ── Disk is unlocked and unsealed — offer to seal ─────────────────

    panel.innerHTML = `
      <h2>Seal the disk</h2>
      <p>Confirm your passphrase to seal the disk and enable the write-protect tab.</p>

      <div class="seal-row">
        <label for="confirm-pass">Passphrase</label>
        <input id="confirm-pass" type="password" autocomplete="current-password" spellcheck="false">
      </div>

      <div class="seal-strength" aria-live="polite">
        <meter id="strength-meter" min="0" max="100" value="0"
          role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"
          aria-label="Passphrase strength"></meter>
        <span class="seal-strength-label" id="strength-label"></span>
      </div>

      <div class="seal-notice">
        <strong>⚠ No recovery</strong>${RECOVERY_NOTICE}
      </div>
    `;
    panel.appendChild(errorEl);

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'seal-actions';
    const btnSeal = document.createElement('button');
    btnSeal.className = 'primary';
    btnSeal.textContent = '🔒 Seal disk';
    const btnCancel = document.createElement('button');
    btnCancel.textContent = 'Cancel';
    actionsDiv.appendChild(btnSeal);
    actionsDiv.appendChild(btnCancel);
    panel.appendChild(actionsDiv);

    const passIn = panel.querySelector('#confirm-pass');
    const meter = panel.querySelector('#strength-meter');
    const label = panel.querySelector('#strength-label');
    buildStrengthMeter(passIn, meter, label);

    btnCancel.addEventListener('click', () => navigate('disk'));

    btnSeal.addEventListener('click', async () => {
      errorEl.textContent = '';
      const p = passIn.value;
      if (!p) { errorEl.textContent = 'Enter your passphrase.'; return; }
      // Verify passphrase by attempting a re-lock/unlock
      playSeek();
      try {
        lock();
        await unlock(p);
        const sealedDate = new Date().toISOString().split('T')[0];
        await updateMeta({ sealed: true, sealedDate });
        clearInput(passIn);
        animateTab(tabEl, true);
        playClick();
        setTimeout(() => navigate('export'), 600);
      } catch {
        errorEl.textContent = 'Wrong passphrase or damaged disk.';
        clearInput(passIn);
      }
    });

    passIn.addEventListener('keydown', e => { if (e.key === 'Enter') btnSeal.click(); });
    passIn.focus();

  } else {
    // ── Disk is sealed — offer to unseal ─────────────────────────────

    panel.innerHTML = `
      <h2>Unseal the disk</h2>
      <p>Enter your passphrase to remove write protection and edit items.</p>

      <div class="seal-row">
        <label for="unseal-pass">Passphrase</label>
        <input id="unseal-pass" type="password" autocomplete="current-password" spellcheck="false">
      </div>
    `;
    panel.appendChild(errorEl);

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'seal-actions';
    const btnUnseal = document.createElement('button');
    btnUnseal.className = 'primary';
    btnUnseal.textContent = '🔓 Unseal';
    const btnCancel = document.createElement('button');
    btnCancel.textContent = 'Cancel';
    actionsDiv.appendChild(btnUnseal);
    actionsDiv.appendChild(btnCancel);
    panel.appendChild(actionsDiv);

    const passIn = panel.querySelector('#unseal-pass');

    btnCancel.addEventListener('click', () => navigate('disk'));

    btnUnseal.addEventListener('click', async () => {
      errorEl.textContent = '';
      const p = passIn.value;
      if (!p) { errorEl.textContent = 'Enter your passphrase.'; return; }
      playSeek();
      try {
        lock();
        await unlock(p);
        await updateMeta({ sealed: false });
        clearInput(passIn);
        animateTab(tabEl, false);
        playClick();
        setTimeout(() => navigate('disk'), 400);
      } catch {
        errorEl.textContent = 'Wrong passphrase or damaged disk.';
        clearInput(passIn);
      }
    });

    passIn.addEventListener('keydown', e => { if (e.key === 'Enter') btnUnseal.click(); });
    passIn.focus();
  }

  wrap.appendChild(panel);
  container.appendChild(wrap);
}
