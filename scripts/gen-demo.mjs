#!/usr/bin/env node

/**
 * scripts/gen-demo.mjs — CLI wrapper for demo generation
 *
 * Thin Node CLI that imports src/demo/build-demo.js and exports as JSON.
 * The actual demo builder logic is in src/demo/build-demo.js (browser-compatible).
 */

import { buildDemoItems } from '../src/demo/build-demo.js';

// If run directly as script, output JSON to stdout
if (import.meta.url === `file://${process.argv[1]}`) {
  const items = await buildDemoItems();
  
  // Export as JSON to stdout for demo builder
  console.log(JSON.stringify({
    familyName: 'Sample Family',
    items: items.map(it => ({
      ...it,
      data: it.data instanceof Uint8Array 
        ? Array.from(it.data)
        : (typeof it.data === 'string' ? it.data : Array.from(new TextEncoder().encode(it.data))),
    })),
  }, null, 2));
}

export { buildDemoItems };
