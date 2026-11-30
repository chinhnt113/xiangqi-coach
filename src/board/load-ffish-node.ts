// Node-only ffish loader. Browsers use ffish-es6 instead and pass that module to createRulesOracle.
//
// ffish ships old Emscripten glue: when a global `fetch` exists (Node 18+) it tries to fetch the .wasm
// by file path and fails. Hiding `fetch` while the module is required makes it read the file from
// disk instead. `require('ffish')` returns the Module object itself (not a factory), which fires
// onRuntimeInitialized once the WASM is ready. The initialized module is cached per process.

import { createRequire } from 'node:module';
import type { FfishModule } from './rules-oracle.js';

interface EmscriptenModule extends FfishModule {
  onRuntimeInitialized?: () => void;
  onAbort?: (reason: unknown) => void;
}

let cached: Promise<FfishModule> | undefined;

function isReady(module: EmscriptenModule): boolean {
  try {
    new module.Board('xiangqi').delete();
    return true;
  } catch {
    return false; // Board is not registered until the runtime has initialized.
  }
}

async function load(): Promise<FfishModule> {
  const require = createRequire(import.meta.url);
  const savedFetch = globalThis.fetch;
  let module: EmscriptenModule;
  try {
    Reflect.deleteProperty(globalThis, 'fetch');
    // require() is untyped; the shape is checked by the readiness probe below.
    module = require('ffish') as EmscriptenModule;
  } finally {
    globalThis.fetch = savedFetch;
  }

  if (!isReady(module)) {
    await new Promise<void>((resolve, reject) => {
      module.onRuntimeInitialized = resolve;
      module.onAbort = (reason) => reject(new Error(`ffish failed to initialize: ${String(reason)}`));
      // Guard the race where initialization finished between the probe and the hook assignment.
      if (isReady(module)) resolve();
    });
  }
  return module;
}

/** Load and initialize ffish once per process. A failed load is not cached, so a retry can succeed. */
export function loadFfishNode(): Promise<FfishModule> {
  cached ??= load().catch((error: unknown) => {
    cached = undefined;
    throw error;
  });
  return cached;
}
