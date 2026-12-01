// UCI client for Pikafish over any UciTransport (native process or WASM worker).
//
// analyse() runs one MultiPV search and resolves with the deepest exact line per rank. Calls are serialized: a second call waits until the first ends. Every search is bracketed by isready/readyok before `go` and `bestmove` after.
//
// Every search starts with `ucinewgame`, so the same position gives the same result whatever ran before. A position Pikafish refuses fails the search with the engine's `CRITICAL ERROR` line: native Pikafish exits on it, while the WASM build keeps running and would search the previous position.

import { parseInfoLine, recordDeepest, type InfoLine } from './parse-info-line.js';
import type { UciTransport } from './uci-transport.js';

/** Side to move as written in a Pikafish FEN: `w` is Red, `b` is Black. */
export type Side = 'w' | 'b';

export type EngineScore = {
  scoreCp: number | null;
  mate: number | null;
  wdl?: [number, number, number] | null;
};

/** One MultiPV line. Scores are from the side to move's point of view, as UCI reports them. */
export type EngineLine = {
  rank: number;
  move: string;
  scoreCp: number | null;
  mate: number | null;
  wdl: [number, number, number] | null;
  pv: string[];
};

export type EngineResult = {
  fen: string;
  /** Depth of the rank 1 line; 0 when the side to move has no legal move. */
  depth: number;
  lines: EngineLine[];
};

/** Give `depth`, `movetime` (ms), or both; the search stops at whichever comes first. */
export type AnalyseOptions = { depth?: number; movetime?: number; multipv: number };

/** Search timeouts: movetime + movetimeGraceMs, or depthTimeoutMs when only depth is given. */
export type UciEngineOptions = { depthTimeoutMs?: number; movetimeGraceMs?: number };

const MAX_MULTIPV = 128; // Pikafish's MultiPV spin maximum
const FEN_PATTERN = /^([1-9kabnrcpKABNRCP]+\/){9}[1-9kabnrcpKABNRCP]+ [wb]( [^\r\n]*)?$/;

const negate = (value: number | null): number | null => (value === null ? null : 0 - value);

/** Converts a side-to-move score to Red's point of view, so detectors never flip signs themselves. Also reverses `wdl` when present. */
export function redPov<T extends EngineScore>(score: T, sideToMove: Side): T {
  if (sideToMove === 'w') return score;
  const flipped: T = { ...score, scoreCp: negate(score.scoreCp), mate: negate(score.mate) };
  if (score.wdl) flipped.wdl = [score.wdl[2], score.wdl[1], score.wdl[0]];
  return flipped;
}

/** A failed search. The message never contains the FEN, so a UI that shows it by mistake does not print a position; the FEN is kept in `fen` for logs. */
export class EngineSearchError extends Error {
  constructor(
    message: string,
    readonly fen: string,
  ) {
    super(message);
    this.name = 'EngineSearchError';
  }
}

/** The engine's CRITICAL ERROR line without the echoed `position fen ...` command. */
function refusal(line: string, fen: string): EngineSearchError {
  const reason = /Reason:\s*(.*)$/.exec(line)?.[1]?.trim() || 'no reason given';
  return new EngineSearchError(`Pikafish refused the position (CRITICAL ERROR): ${reason}`, fen);
}

function validate(fen: string, options: AnalyseOptions): void {
  if (!FEN_PATTERN.test(fen)) throw new EngineSearchError('Invalid xiangqi FEN', fen);
  const { depth, movetime, multipv } = options;
  if (depth === undefined && movetime === undefined) throw new Error('analyse needs depth or movetime');
  if (depth !== undefined && !(Number.isInteger(depth) && depth >= 1 && depth <= 245)) {
    throw new Error(`depth must be an integer from 1 to 245, got ${depth}`);
  }
  if (movetime !== undefined && !(Number.isInteger(movetime) && movetime >= 1)) {
    throw new Error(`movetime must be a positive integer of milliseconds, got ${movetime}`);
  }
  if (!(Number.isInteger(multipv) && multipv >= 1 && multipv <= MAX_MULTIPV)) {
    throw new Error(`multipv must be an integer from 1 to ${MAX_MULTIPV}, got ${multipv}`);
  }
}

function buildResult(fen: string, table: Map<number, InfoLine>): EngineResult {
  const lines = [...table.values()]
    .sort((a, b) => a.multipv - b.multipv)
    .map((info): EngineLine => ({
      rank: info.multipv,
      move: info.pv[0] ?? '',
      scoreCp: info.scoreCp,
      mate: info.mate,
      wdl: info.wdl,
      pv: info.pv,
    }));
  return { fen, depth: table.get(1)?.depth ?? 0, lines };
}

export class UciEngine {
  readonly #transport: UciTransport;
  #queue: Promise<unknown> = Promise.resolve();
  #initialized = false;
  #failure: Error | null = null;
  /** Line and failure handlers of the search in progress, if any. */
  #onLine: ((line: string) => void) | null = null;
  #onFailure: ((error: Error) => void) | null = null;
  readonly #depthTimeoutMs: number;
  readonly #movetimeGraceMs: number;

  constructor(transport: UciTransport, options: UciEngineOptions = {}) {
    this.#transport = transport;
    this.#depthTimeoutMs = options.depthTimeoutMs ?? 30_000;
    this.#movetimeGraceMs = options.movetimeGraceMs ?? 5_000;
    transport.onLine((line) => this.#onLine?.(line));
    transport.onError((error) => {
      this.#failure ??= error;
      this.#onFailure?.(error);
    });
  }

  analyse(fen: string, options: AnalyseOptions): Promise<EngineResult> {
    const trimmed = fen.trim();
    try {
      validate(trimmed, options);
    } catch (error) {
      return Promise.reject(error);
    }
    const run = this.#queue.then(() => this.#search(trimmed, options));
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /** Quits the engine; pending and later analyse calls reject. */
  close(): void {
    const error = new Error('UCI engine closed');
    this.#failure ??= error;
    this.#onFailure?.(error);
    this.#transport.close();
  }

  #search(fen: string, options: AnalyseOptions): Promise<EngineResult> {
    if (this.#failure) return Promise.reject(this.#failure);
    const send = (line: string): void => this.#transport.send(line);

    return new Promise<EngineResult>((resolve, reject) => {
      const table = new Map<number, InfoLine>();
      /** The engine's `CRITICAL ERROR` line for this search, if it refused the position. */
      let rejected: string | null = null;
      const timeoutMs =
        options.movetime !== undefined ? options.movetime + this.#movetimeGraceMs : this.#depthTimeoutMs;
      let phase: 'uci' | 'ready' | 'search' = this.#initialized ? 'ready' : 'uci';

      const finish = (error: Error | null, result?: EngineResult): void => {
        clearTimeout(timer);
        this.#onLine = null;
        this.#onFailure = null;
        if (error || !result) reject(error ?? new Error('search ended without a result'));
        else resolve(result);
      };
      // A stopped search still prints `bestmove` later. The next search ignores it because Pikafish finishes the search before applying the next setoption, so that stale bestmove arrives before the next readyok.
      const timer = setTimeout(() => {
        send('stop');
        finish(new EngineSearchError(`Search timed out after ${timeoutMs} ms`, fen));
      }, timeoutMs);

      const startSync = (): void => {
        phase = 'ready';
        send(`setoption name MultiPV value ${options.multipv}`);
        send('ucinewgame'); // clears the hash so results do not depend on earlier searches
        send(`position fen ${fen}`);
        send('isready');
      };
      const goCommand = [
        'go',
        ...(options.depth !== undefined ? ['depth', String(options.depth)] : []),
        ...(options.movetime !== undefined ? ['movetime', String(options.movetime)] : []),
      ].join(' ');

      // Native Pikafish exits right after printing the reason; report the reason, not the exit.
      this.#onFailure = (error) => finish(rejected === null ? error : refusal(rejected, fen));
      this.#onLine = (line) => {
        if (line.includes('CRITICAL ERROR')) {
          rejected ??= line.trim();
          return;
        }
        if (phase === 'uci') {
          if (line.trim() !== 'uciok') return;
          this.#initialized = true;
          send('setoption name UCI_ShowWDL value true');
          startSync();
        } else if (phase === 'ready') {
          if (line.trim() !== 'readyok') return;
          // Pikafish prints the error while handling `position`, before readyok, so `go` is never sent.
          if (rejected !== null) {
            finish(refusal(rejected, fen));
            return;
          }
          phase = 'search';
          send(goCommand);
        } else if (line.startsWith('bestmove')) {
          finish(rejected === null ? null : refusal(rejected, fen), buildResult(fen, table));
        } else {
          const info = parseInfoLine(line);
          if (info) recordDeepest(table, info);
        }
      };

      if (phase === 'uci') send('uci');
      else startSync();
    });
  }
}
