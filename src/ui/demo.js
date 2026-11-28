/**
 * src/ui/demo.js — Demo mode for LAST DISK
 *
 * Loads a pre-sealed sample disk with synthetic documents (marked SAMPLE).
 * Requires ?demo=1 in the query parameters.
 * 
 * The demo disk is pre-sealed with passphrase "demo" so a judge or reviewer
 * can verify the entire flow without needing to generate a real disk.
 */

import { buildDemoItems } from '../../scripts/gen-demo.mjs';
import { seal } from '../lib/crypto.js';
import { pack } from '../lib/container.js';
import { VIEWER_TEMPLATE } from '../generated/viewer-template.js';
import { navigate } from '../main.js';

const DEMO_PASSPHRASE = 'demo';

/**
 * Generate a demo disk with sample items and seal it
 */
async function generateDemoDisk() {
  const items = await buildDemoItems();
  
  // Convert items to format needed by pack()
  const files = items.map(it => ({
    name: it.name,
    type: it.type || 'binary',
    mimeType: it.type,
    data: it.data instanceof Uint8Array ? it.data : new TextEncoder().encode(it.data),
  }));

  // Pack and seal
  const archive = await pack(files);
  const container = await seal(archive, DEMO_PASSPHRASE);

  // Create base64 container for viewer
  let base64Container = '';
  const CH = 0x8000;
  for (let i = 0; i < container.length; i += CH) {
    base64Container += btoa(String.fromCharCode(...container.subarray(i, i + CH)));
  }

  // Create label
  const label = {
    familyName: 'Sample Family',
    sealedDate: new Date().toISOString().split('T')[0],
    sealed: true,
    items: files.length,
  };

  // Create the HTM viewer with embedded container
  const labelJson = JSON.stringify(label);
  const htm = VIEWER_TEMPLATE
    .replace(
      /<script type="application\/json" id="label">.*?<\/script>/s,
      `<script type="application/json" id="label">${labelJson}</script>`
    )
    .replace(
      /<script type="application\/octet-stream" id="ldsk">.*?<\/script>/s,
      `<script type="application/octet-stream" id="ldsk">${base64Container}</script>`
    );

  return { htm, label, files };
}

/**
 * Create a downloadable blob from HTM content
 */
function createDownloadLink(htm, filename) {
  const blob = new Blob([htm], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  return { a, url };
}

export async function mountDemo(container) {
  container.innerHTML = '';

  // Create a temporary message while generating
  const loading = document.createElement('div');
  loading.style.cssText = 'padding: 2rem; text-align: center; min-height: 300px; display: flex; align-items: center; justify-content: center; flex-direction: column;';
  loading.innerHTML = `
    <h2>Sample Disk</h2>
    <p style="margin: 1rem 0; color: var(--color-text-secondary);">Generating sample household documents...</p>
    <p style="font-size: 0.9rem; color: var(--color-text-secondary);">This disk is pre-sealed with passphrase <code style="background: var(--color-bg); padding: 2px 4px; border-radius: 3px;">demo</code></p>
  `;
  container.appendChild(loading);

  try {
    const { htm, label, files } = await generateDemoDisk();

    // Build demo UI
    container.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = `
.demo-container {
  max-width: 800px;
  margin: 0 auto;
  padding: var(--space-md);
}
.demo-header {
  background: var(--color-accent);
  color: #fff;
  padding: var(--space-md);
  border-radius: var(--border-radius-lg);
  margin-bottom: var(--space-lg);
}
.demo-header h2 {
  margin: 0 0 0.5rem 0;
  font-size: 1.5rem;
}
.demo-header p {
  margin: 0;
  opacity: 0.95;
}
.demo-info {
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: var(--border-radius-md);
  padding: var(--space-md);
  margin-bottom: var(--space-lg);
}
.demo-info h3 {
  margin: 0 0 0.5rem 0;
  font-size: 1rem;
}
.demo-info ol {
  margin: 0;
  padding-left: 1.5rem;
}
.demo-info li {
  margin: 0.5rem 0;
}
.demo-passphrase {
  background: #f5f5dc;
  border: 1px solid #c8b88a;
  padding: var(--space-sm);
  border-radius: 3px;
  font-family: monospace;
  font-size: 0.9rem;
  word-break: break-all;
  margin: 0.5rem 0;
  user-select: all;
}
.demo-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-md);
}
.demo-actions button {
  flex: 1;
  min-width: 150px;
}
.demo-items-list {
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: var(--border-radius-md);
  padding: var(--space-md);
}
.demo-items-list h3 {
  margin: 0 0 1rem 0;
}
.demo-items-list ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.demo-items-list li {
  padding: 0.5rem 0;
  border-bottom: 1px solid var(--color-border);
}
.demo-items-list li:last-child {
  border-bottom: none;
}
.demo-items-list .item-name {
  font-weight: 500;
}
.demo-items-list .item-category {
  font-size: 0.85rem;
  color: var(--color-text-secondary);
}
    `;
    container.appendChild(style);

    // Header
    const header = document.createElement('div');
    header.className = 'demo-header';
    header.innerHTML = `
      <h2>🖬 Sample LAST DISK</h2>
      <p>This is a pre-sealed demonstration disk with sample family documents (marked SAMPLE). Use the passphrase <strong>demo</strong> to open it.</p>
    `;
    container.appendChild(header);

    // Info section
    const info = document.createElement('div');
    info.className = 'demo-info';
    info.innerHTML = `
      <h3>How to use this demo:</h3>
      <ol>
        <li><strong>Download the sealed disk</strong> using the button below</li>
        <li>Go to the <strong>Drill (verify)</strong> screen and choose the downloaded file</li>
        <li>When prompted, enter the passphrase: <span class="demo-passphrase" onclick="this.select ? this.select() : this.setSelectionRange(0, this.textContent.length)">demo</span></li>
        <li>Verify that all ${files.length} sample documents decrypt and show correctly</li>
        <li>Explore the other screens using the navigation menu at the top</li>
      </ol>
    `;
    container.appendChild(info);

    // Items list
    const itemsList = document.createElement('div');
    itemsList.className = 'demo-items-list';
    itemsList.innerHTML = `
      <h3>Contents (${files.length} items):</h3>
      <ul>
        ${files.map(f => `
          <li>
            <div class="item-name">${f.name}</div>
            <div class="item-category">${f.type}</div>
          </li>
        `).join('')}
      </ul>
    `;
    container.appendChild(itemsList);

    // Actions
    const actions = document.createElement('div');
    actions.className = 'demo-actions';
    actions.style.marginTop = 'var(--space-lg)';

    const btnDownload = document.createElement('button');
    btnDownload.className = 'primary';
    btnDownload.textContent = 'Download Sealed Disk (HTM)';
    btnDownload.addEventListener('click', () => {
      const { a, url } = createDownloadLink(htm, 'LASTDISK.HTM');
      a.click();
      URL.revokeObjectURL(url);
    });
    actions.appendChild(btnDownload);

    const btnDrill = document.createElement('button');
    btnDrill.textContent = 'Go to Drill';
    btnDrill.addEventListener('click', () => navigate('drill'));
    actions.appendChild(btnDrill);

    const btnDisk = document.createElement('button');
    btnDisk.textContent = 'View Disk Screen';
    btnDisk.addEventListener('click', () => navigate('disk'));
    actions.appendChild(btnDisk);

    const btnChecklist = document.createElement('button');
    btnChecklist.textContent = 'View Checklist';
    btnChecklist.addEventListener('click', () => navigate('checklist'));
    actions.appendChild(btnChecklist);

    container.appendChild(actions);

    // Add info box about demo nature
    const disclaimer = document.createElement('p');
    disclaimer.style.cssText = 'margin-top: var(--space-lg); font-size: 0.85rem; color: var(--color-text-secondary); text-align: center;';
    disclaimer.innerHTML = 'This is a demonstration. All documents are marked <strong>SAMPLE</strong> and are for testing only.';
    container.appendChild(disclaimer);

  } catch (error) {
    container.innerHTML = `
      <div style="padding: 2rem; color: var(--color-error);">
        <h2>Error loading demo</h2>
        <p>${error.message}</p>
        <button onclick="location.href='#disk'">Return to main disk</button>
      </div>
    `;
  }
}
