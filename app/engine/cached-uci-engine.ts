// UciEngine that remembers recent search results by position and options.
//
// Every search starts with `ucinewgame` and runs on one thread, so the same position and options give the same lines. In Learn mode the coach sheet of the player's position is built while the player thinks; reviewMove then asks for the same searches and gets them from here, so the review after a move costs only the searches the prefetch did not cover. The game review uses the same trick to report progress: it reviews move by move, then reviewGame assembles the result from cached searches.

import { UciEngine, type AnalyseOptions, type EngineResult } from '../../src/engine/uci-engine.js';
import type { UciTransport } from '../../src/engine/uci-transport.js';

// ponytail: plain LRU by insertion order; a game review of 60 moves needs a few hundred entries of a few KB each.
const DEFAULT_CAPACITY = 600;

export function analyseKey(fen: string, options: AnalyseOptions): string {
  return `${fen.trim()}|d${options.depth ?? '-'}|t${options.movetime ?? '-'}|m${options.multipv}`;
}

export class CachedUciEngine extends UciEngine {
  readonly #cache = new Map<string, Promise<EngineResult>>();
  readonly #capacity: number;

  constructor(transport: UciTransport, capacity = DEFAULT_CAPACITY) {
    super(transport);
    this.#capacity = capacity;
  }

  override analyse(fen: string, options: AnalyseOptions): Promise<EngineResult> {
    const key = analyseKey(fen, options);
    const hit = this.#cache.get(key);
    if (hit) {
      // Refresh recency.
      this.#cache.delete(key);
      this.#cache.set(key, hit);
      return hit;
    }
    const run = super.analyse(fen, options);
    this.#cache.set(key, run);
    // A failed search is not remembered, so the next call retries.
    run.catch(() => {
      if (this.#cache.get(key) === run) this.#cache.delete(key);
    });
    while (this.#cache.size > this.#capacity) {
      const oldest = this.#cache.keys().next().value;
      if (oldest === undefined) break;
      this.#cache.delete(oldest);
    }
    return run;
  }
}
