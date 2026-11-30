// Demo page entry: analyses one FEN with Pikafish WASM in the browser and prints the EngineResult. Bundled by esbuild into demo/build/demo.js. Sets window.demoResult or window.demoError for scripts/check-demo-headless.mjs.

import { UciEngine, type EngineResult } from '../src/engine/uci-engine.js';
import { createWasmTransport } from '../src/engine/wasm-transport.js';

declare global {
  interface Window {
    demoResult?: EngineResult;
    demoError?: string;
  }
}

// Central Cannon vs Screen Horses after three moves, Black to move.
const FEN = 'r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R b';
const OPTIONS = { movetime: 2000, multipv: 3 };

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
    if (sessionStorage.getItem('coiReloaded')) throw new Error('page is not cross-origin isolated');
    status.textContent = 'waiting for cross-origin isolation reload';
    return;
  }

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
    const result = await engine.analyse(FEN, OPTIONS);
    status.textContent = `done in ${Math.round(performance.now() - started)} ms`;
    element('result').textContent = JSON.stringify(result, null, 2);
    window.demoResult = result;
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
