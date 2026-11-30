// Rules oracle: a thin wrapper over ffish (Fairy-Stockfish compiled to WASM) for xiangqi legality.
// Isomorphic: callers pass an already-initialized ffish module (Node: load-ffish-node.ts; browser:
// ffish-es6). This file never imports ffish itself.
//
// Notation boundary: ffish numbers ranks 1..10 (Red's central cannon is "h3e3"); this project uses
// Pikafish ranks 0..9 ("h2e2"). Every move crossing this boundary is converted. FEN needs no change.

import { opponent } from './board-types.js';
import { isInCheck } from './legal-moves.js';
import { parseFen } from './parse-fen.js';
import { placementErrors } from './piece-placement.js';

const VARIANT = 'xiangqi';
/** Pikafish rejects a FEN whose rule-60 counter or move number is outside these (position.cpp). */
const MAX_HALFMOVE_CLOCK = 119;
const MAX_FULLMOVE_NUMBER = 100_000;

/** The subset of an ffish Board instance this wrapper uses. */
export interface FfishBoard {
  legalMoves(): string;
  push(uciMove: string): boolean;
  fen(): string;
  isGameOver(claimDraw?: boolean): boolean;
  delete(): void;
}

/** The subset of the ffish module this wrapper uses (ffish and ffish-es6 both satisfy it). */
export interface FfishModule {
  Board: new (variant?: string, fen?: string, is960?: boolean) => FfishBoard;
  validateFen(fen: string, variant?: string, chess960?: boolean): number;
}

export interface RulesOracle {
  /** Legal moves in Pikafish notation. Throws on an invalid FEN. */
  legalMoves(fen: string): string[];
  /** True when ffish accepts the FEN and Pikafish can analyse it: pieces on reachable squares, the side not to move not in check, counters in range. */
  isLegalFen(fen: string): boolean;
  /** FEN after playing Pikafish-notation moves from `fen`. Throws on an invalid FEN or illegal move. */
  playMoves(fen: string, moves: readonly string[]): string;
  /** FENs of a seeded random game from the start position: index 0 is the start, then one per ply. */
  randomPlayout(seed: number, plies: number): string[];
}

const FFISH_MOVE = /^([a-i])(10|[1-9])([a-i])(10|[1-9])$/;
const PIKAFISH_MOVE = /^([a-i])([0-9])([a-i])([0-9])$/;

function shiftRanks(move: string, pattern: RegExp, delta: number): string {
  const m = pattern.exec(move);
  if (!m || !m[1] || !m[2] || !m[3] || !m[4]) throw new Error(`Invalid move "${move}"`);
  return `${m[1]}${Number(m[2]) + delta}${m[3]}${Number(m[4]) + delta}`;
}

/** "h3e3" (ffish, ranks 1..10) -> "h2e2" (Pikafish, ranks 0..9). */
export function ffishMoveToUci(move: string): string {
  return shiftRanks(move, FFISH_MOVE, -1);
}

/** "h2e2" (Pikafish, ranks 0..9) -> "h3e3" (ffish, ranks 1..10). */
export function uciMoveToFfish(move: string): string {
  return shiftRanks(move, PIKAFISH_MOVE, 1);
}

/** mulberry32: small, fast, seedable 32-bit PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function splitMoves(list: string): string[] {
  return list.split(' ').filter((m) => m.length > 0);
}

export function createRulesOracle(ffish: FfishModule): RulesOracle {
  // ffish registers variants lazily on the first Board construction; before that, validateFen rejects
  // even the xiangqi start position. Constructing one board up front makes every call below reliable.
  new ffish.Board(VARIANT).delete();

  const isLegalFen = (fen: string): boolean => {
    try {
      if (ffish.validateFen(fen, VARIANT) !== 1) return false;
      // ffish accepts FENs that make Pikafish exit: impossible placements (an elephant off its 7 squares),
      // the side not to move in check (facing generals included), and counters outside Pikafish's ranges.
      const board = parseFen(fen);
      return (
        placementErrors(board).length === 0 &&
        !isInCheck(board, opponent(board.sideToMove)) &&
        board.halfmoveClock <= MAX_HALFMOVE_CLOCK &&
        board.fullmoveNumber <= MAX_FULLMOVE_NUMBER
      );
    } catch {
      return false;
    }
  };

  /** Run `fn` on a fresh board and always free the WASM memory afterwards. */
  const withBoard = <T>(fen: string | undefined, fn: (board: FfishBoard) => T): T => {
    if (fen !== undefined && !isLegalFen(fen)) throw new Error(`Invalid xiangqi FEN: "${fen}"`);
    const board = fen === undefined ? new ffish.Board(VARIANT) : new ffish.Board(VARIANT, fen);
    try {
      return fn(board);
    } finally {
      board.delete();
    }
  };

  return {
    isLegalFen,

    legalMoves: (fen) => withBoard(fen, (board) => splitMoves(board.legalMoves()).map(ffishMoveToUci)),

    playMoves: (fen, moves) =>
      withBoard(fen, (board) => {
        for (const move of moves) {
          if (!board.push(uciMoveToFfish(move))) throw new Error(`Illegal move "${move}" from "${board.fen()}"`);
        }
        return board.fen();
      }),

    randomPlayout: (seed, plies) => {
      if (!Number.isInteger(seed)) throw new RangeError(`Seed must be an integer, got ${seed}`);
      if (!Number.isInteger(plies) || plies < 0) throw new RangeError(`Plies must be a non-negative integer, got ${plies}`);
      const random = mulberry32(seed);
      return withBoard(undefined, (board) => {
        const fens = [board.fen()];
        for (let ply = 0; ply < plies && !board.isGameOver(); ply++) {
          const moves = splitMoves(board.legalMoves());
          const move = moves[Math.floor(random() * moves.length)];
          if (move === undefined) break; // no legal moves: game over
          if (!board.push(move)) throw new Error(`ffish rejected its own legal move "${move}" in "${board.fen()}"`);
          fens.push(board.fen());
        }
        return fens;
      });
    },
  };
}
