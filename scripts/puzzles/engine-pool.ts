// A few native Pikafish processes for the puzzle scripts. Each search runs on one engine at a time
// (UciEngine clears the hash before every search), so results do not depend on which engine ran them.

import { availableParallelism } from 'node:os';
import { createNativeTransport } from '../../src/engine/native-transport.js';
import { UciEngine, type AnalyseOptions, type EngineResult } from '../../src/engine/uci-engine.js';

export type EnginePool = {
  size: number;
  /** Runs `fn` for every item with at most `size` searches in flight; results keep the input order. */
  map<T, R>(items: readonly T[], fn: (item: T, analyse: (fen: string, options: AnalyseOptions) => Promise<EngineResult>, index: number) => Promise<R>): Promise<R[]>;
  close(): void;
};

export function defaultPoolSize(): number {
  const fromEnv = Number(process.env.PUZZLE_ENGINES);
  if (Number.isInteger(fromEnv) && fromEnv > 0) return fromEnv;
  return Math.max(1, Math.min(6, availableParallelism() - 2));
}

export function createEnginePool(size = defaultPoolSize()): EnginePool {
  if (!process.env.PIKAFISH_BIN) throw new Error('PIKAFISH_BIN is not set: point it at a native Pikafish binary (see README, Engine)');
  // Deep mate searches on crowded boards can take a while; a hung engine still fails the run.
  const engines = Array.from({ length: size }, () => new UciEngine(createNativeTransport(), { depthTimeoutMs: 120_000 }));
  // Close the engines when the process is interrupted, so no Pikafish process outlives the script.
  const onSignal = (): void => {
    close();
    process.exit(130);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  let closed = false;
  function close(): void {
    if (closed) return;
    closed = true;
    for (const engine of engines) engine.close();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }

  return {
    size,
    close,
    async map(items, fn) {
      const results: Awaited<ReturnType<typeof fn>>[] = [];
      let next = 0;
      await Promise.all(
        engines.map(async (engine) => {
          const analyse = (fen: string, options: AnalyseOptions): Promise<EngineResult> => engine.analyse(fen, options);
          while (next < items.length) {
            const index = next++;
            results[index] = await fn(items[index] as (typeof items)[number], analyse, index);
          }
        }),
      );
      return results;
    },
  };
}
