// The app's one rules oracle (ffish WASM) and one Pikafish WASM engine, shared by the bot and the coach. UciEngine queues searches, so bot and coach calls never overlap.
//
// Loading starts at app start-up; pages that need the engine await whenEngineReady() behind the loading screen. The first visit downloads the net (about 50 MB); the service worker caches it for later visits and offline play.

import * as ffishEs6 from 'ffish-es6';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { START_FEN } from '../../src/game/game-record.js';
import { createWasmTransport } from '../../src/engine/wasm-transport.js';
import { CachedUciEngine } from './cached-uci-engine.js';
import { ENGINE_START_TIMEOUT_MESSAGE, ENGINE_START_TIMEOUT_MS, withStartTimeout } from './start-timeout.js';
import { timings } from './timings.js';
import { errorText, PlayerError } from '../ui/error-text.js';

// ffish-es6 ships ESM JavaScript (`export default Module`) without "type": "module", so TypeScript (NodeNext) types the default export as the CommonJS namespace. In the esbuild bundle `.default` is the factory the package's ffish.d.ts declares as `Module`; the cast restores that declared type.
const loadFfish = ffishEs6.default as unknown as typeof ffishEs6.Module;

export interface Analysis {
  readonly oracle: RulesOracle;
  readonly engine: CachedUciEngine;
}

export type EngineStatus =
  | { readonly state: 'loading'; readonly step: 'rules' | 'net' | 'engine'; readonly loaded: number; readonly total: number }
  | { readonly state: 'ready' }
  | { readonly state: 'failed'; readonly message: string };

let status: EngineStatus = { state: 'loading', step: 'rules', loaded: 0, total: 0 };
const listeners = new Set<(status: EngineStatus) => void>();
let loading: Promise<Analysis> | null = null;

function setStatus(next: EngineStatus): void {
  status = next;
  for (const listener of listeners) listener(next);
}

export function engineStatus(): EngineStatus {
  return status;
}

/** Calls `listener` on every status change until the returned function is called. */
export function onEngineStatus(listener: (status: EngineStatus) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** On the first visit the service worker installs while the page loads. Waiting (at most 3 s) until it controls the page lets it cache the engine files this visit fetches, so the next start works offline. */
async function serviceWorkerControl(): Promise<void> {
  if (!('serviceWorker' in navigator) || navigator.serviceWorker.controller) return;
  await Promise.race([
    new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
}

async function load(): Promise<Analysis> {
  const started = performance.now();
  await serviceWorkerControl();
  if (!self.crossOriginIsolated) throw new PlayerError('Trang chưa sẵn sàng để chạy máy cờ. Hãy tải lại trang.');
  setStatus({ state: 'loading', step: 'rules', loaded: 0, total: 0 });
  // The app bundle copies ffish.wasm into engine/; resolve it relative to the page so any base path works.
  const oracle = createRulesOracle(await loadFfish({ locateFile: (file: string) => `engine/${file}` }));
  setStatus({ state: 'loading', step: 'net', loaded: 0, total: 0 });
  let netDownloaded = (): void => undefined;
  const netDone = new Promise<void>((resolve) => (netDownloaded = resolve));
  const abort = new AbortController();
  let engine: CachedUciEngine | null = null;
  const starting = (async (): Promise<CachedUciEngine> => {
    const transport = await createWasmTransport({
      engineBaseUrl: 'engine/',
      workerUrl: 'pikafish-worker.js',
      signal: abort.signal,
      onNetProgress: (loaded, total) => {
        setStatus({ state: 'loading', step: loaded >= total ? 'engine' : 'net', loaded, total });
        if (loaded >= total) netDownloaded();
      },
    });
    engine = new CachedUciEngine(transport);
    // One tiny search runs the UCI handshake now instead of during the first bot move.
    await engine.analyse(START_FEN, { depth: 1, multipv: 1 });
    return engine;
  })();
  try {
    const ready = await withStartTimeout(starting, netDone, ENGINE_START_TIMEOUT_MS, ENGINE_START_TIMEOUT_MESSAGE);
    timings.engineLoadMs = Math.round(performance.now() - started);
    return { oracle, engine: ready };
  } catch (error) {
    // Stop the worker of a start that failed or hung, so "Thử lại" begins from scratch.
    abort.abort();
    // `engine` is assigned inside the async block above; TypeScript's flow analysis cannot see that and narrows it to null here.
    (engine as CachedUciEngine | null)?.close();
    throw error;
  }
}

/** Starts loading once; later calls return the same promise. A failed load can be retried by calling again. */
export function whenEngineReady(): Promise<Analysis> {
  loading ??= load().then(
    (analysis) => {
      setStatus({ state: 'ready' });
      return analysis;
    },
    (error: unknown) => {
      loading = null;
      setStatus({ state: 'failed', message: errorText(error, 'Máy cờ gặp lỗi khi khởi động. Hãy bấm Thử lại hoặc tải lại trang.') });
      throw error;
    },
  );
  return loading;
}
