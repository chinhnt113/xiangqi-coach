// UCI transport over Pikafish WASM running in a browser worker, demo/pikafish-worker.js. The page must be cross-origin isolated, because the threaded build needs SharedArrayBuffer.
//
// Worker protocol: post {type:'init', jsUrl, wasmUrl, netUrls, netBytes}, then {type:'command', command}. The worker posts {type:'line'|'stderr'|'net-progress'|'net-written'|'ready'|'error'}.

import type { UciTransport } from './uci-transport.js';

export type WasmTransportOptions = {
  /** Directory holding pikafish.js, pikafish.wasm, net-manifest.json and the net parts. */
  engineBaseUrl: string | URL;
  /** URL of the UCI worker script. */
  workerUrl: string | URL;
  /** Called while the net downloads (about 50 MB). */
  onNetProgress?: (loaded: number, total: number) => void;
  /** Aborting before the engine is ready terminates the worker and rejects. */
  signal?: AbortSignal;
};

type NetManifest = { parts: string[]; bytes: number };

type WorkerMessage =
  | { type: 'line' | 'stderr'; line: string }
  | { type: 'net-progress'; loaded: number; total: number }
  | { type: 'net-written'; bytes: number }
  | { type: 'ready' }
  | { type: 'error'; error: string };

function parseManifest(value: unknown): NetManifest {
  const manifest = value as Partial<NetManifest> | null;
  const partsOk =
    Array.isArray(manifest?.parts) &&
    manifest.parts.length > 0 &&
    manifest.parts.every((part) => typeof part === 'string' && /^[\w.-]+$/.test(part));
  if (!partsOk || !Number.isInteger(manifest?.bytes) || (manifest?.bytes ?? 0) <= 0) {
    throw new Error('net-manifest.json must be {"parts": [file names], "bytes": total size}');
  }
  return manifest as NetManifest;
}

/** Starts the worker, loads the engine and the net, and resolves once Pikafish is ready. */
export async function createWasmTransport(options: WasmTransportOptions): Promise<UciTransport> {
  if (!self.crossOriginIsolated) {
    throw new Error('Pikafish WASM needs a cross-origin isolated page (COOP/COEP headers)');
  }
  const base = new URL(options.engineBaseUrl, location.href);
  const response = await fetch(new URL('net-manifest.json', base));
  if (!response.ok) throw new Error(`net-manifest.json fetch failed: ${response.status}`);
  const manifest = parseManifest(await response.json());

  const worker = new Worker(new URL(options.workerUrl, location.href));
  const lineListeners: Array<(line: string) => void> = [];
  const errorListeners: Array<(error: Error) => void> = [];
  let closed = false;

  const fail = (error: Error): void => {
    for (const cb of errorListeners) cb(error);
  };

  await new Promise<void>((resolve, reject) => {
    let ready = false;
    worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      switch (data.type) {
        case 'line':
          for (const cb of lineListeners) cb(data.line);
          break;
        case 'stderr':
          console.warn('[pikafish]', data.line);
          break;
        case 'net-progress':
          options.onNetProgress?.(data.loaded, data.total);
          break;
        case 'ready':
          ready = true;
          resolve();
          break;
        case 'error':
          if (ready) fail(new Error(data.error));
          else reject(new Error(data.error));
          break;
      }
    };
    worker.onerror = (event) => {
      const error = new Error(`Pikafish worker error: ${event.message}`);
      if (ready) fail(error);
      else reject(error);
    };
    const { signal } = options;
    if (signal?.aborted) reject(new Error('Engine start aborted'));
    signal?.addEventListener('abort', () => reject(new Error('Engine start aborted')), { once: true });
    worker.postMessage({
      type: 'init',
      jsUrl: new URL('pikafish.js', base).href,
      wasmUrl: new URL('pikafish.wasm', base).href,
      netUrls: manifest.parts.map((part) => new URL(part, base).href),
      netBytes: manifest.bytes,
    });
  }).catch((error: unknown) => {
    worker.terminate();
    throw error;
  });

  return {
    send: (line) => {
      if (!closed) worker.postMessage({ type: 'command', command: line });
    },
    onLine: (cb) => void lineListeners.push(cb),
    onError: (cb) => void errorListeners.push(cb),
    close: () => {
      if (closed) return;
      closed = true;
      // The worker exposes no clean shutdown; terminating it also stops the pthreads.
      worker.terminate();
    },
  };
}
