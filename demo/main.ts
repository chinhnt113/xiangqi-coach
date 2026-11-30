// Demo page entry: builds the fact sheet of one FEN in the browser (Pikafish WASM for the engine, ffish-es6 for the rules) and prints it. Bundled by esbuild into demo/build/demo.js. Sets window.demoResult or window.demoError for scripts/check-demo-headless.mjs.

import * as ffishEs6 from 'ffish-es6';
import { createRulesOracle } from '../src/board/rules-oracle.js';
import { ALL_DETECTORS } from '../src/detectors/all-detectors.js';
import { UciEngine } from '../src/engine/uci-engine.js';
import { createWasmTransport } from '../src/engine/wasm-transport.js';
import { buildFactSheet } from '../src/fact-sheet/build-fact-sheet.js';
import type { FactSheet } from '../src/fact-sheet/fact-types.js';

declare global {
  interface Window {
    demoResult?: FactSheet;
    demoError?: string;
  }
}

// Central Cannon vs Screen Horses after three moves, Black to move.
const FEN = 'r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R b';
const OPTIONS = { movetime: 2000, multipv: 5 };

// ffish-es6 ships ESM JavaScript (`export default Module`) without "type": "module", so TypeScript (NodeNext) types the default export as the CommonJS namespace. In the esbuild bundle `.default` is the factory the package's ffish.d.ts declares as `Module`; the cast restores that declared type.
const loadFfish = ffishEs6.default as unknown as typeof ffishEs6.Module;

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} missing from demo page`);
  return found;
}

async function main(): Promise<void> {
  const status = element('status');
  element('env').textContent = `crossOriginIsolated=${self.crossOriginIsolated} cores=${navigator.hardwareConcurrency}`;
  element('fen').textContent = FEN;

  if (!self.crossOriginIsolated) {
    // index.html installs coi-sw.js and reloads once; only fail after that reload.
    // index.html sets demoError when registration fails, possibly before #status existed.
    if (window.demoError) throw new Error(window.demoError);
    if (!('serviceWorker' in navigator)) throw new Error('page is not cross-origin isolated and this browser has no service workers');
    // A hard reload bypasses the service worker, so the page loads without isolation.
    if (sessionStorage.getItem('coiReloaded')) throw new Error('page is not cross-origin isolated; reload normally, not with a hard reload');
    status.textContent = 'waiting for cross-origin isolation reload';
    return;
  }

  status.textContent = 'loading rules';
  // scripts/prepare-demo-engine.sh copies ffish.wasm next to the engine; resolve it relative to the page.
  const oracle = createRulesOracle(await loadFfish({ locateFile: (file) => `engine/${file}` }));

  status.textContent = 'loading engine';
  const transport = await createWasmTransport({
    engineBaseUrl: 'engine/',
    workerUrl: 'pikafish-worker.js',
    onNetProgress: (loaded, total) => {
      status.textContent = `net ${(loaded / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB`;
    },
  });
  const engine = new UciEngine(transport);
  try {
    status.textContent = `analysing (movetime ${OPTIONS.movetime} ms, MultiPV ${OPTIONS.multipv})`;
    const started = performance.now();
    const factSheet = await buildFactSheet(FEN, { oracle, engine, detectors: ALL_DETECTORS, ...OPTIONS });
    status.textContent = `done in ${Math.round(performance.now() - started)} ms (${factSheet.facts.length} facts)`;
    element('result').textContent = JSON.stringify(factSheet, null, 2);
    window.demoResult = factSheet;
  } finally {
    engine.close();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  window.demoError = message;
  const status = document.getElementById('status');
  if (status) status.textContent = `failed: ${message}`;
});
