// Immutable game record: start position, played moves, undo, resignation and the game status.
//
// Every function returns a new Game and never mutates its input, so a UI can keep old states (for example to undo by reference) and compare them by identity. Moves use Pikafish UCI notation, ranks 0..9 ("h2e2").
// Legality comes from this project's own move generator (src/board/legal-moves.ts), which is cross-checked against ffish, so the module is synchronous and needs no WASM. The end rules are in game-status.ts.

import { moveToUci, opponent, parseUciMove, type Board, type Piece, type Side } from '../board/board-types.js';
import { applyMove, isInCheck, legalMoves } from '../board/legal-moves.js';
import { parseFen, toFen } from '../board/parse-fen.js';
import { placementErrors } from '../board/piece-placement.js';
import { evaluateStatus, positionKey, type GameStatus } from './game-status.js';

export const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

/** Pikafish refuses a FEN whose rule-60 counter is above this, so a game cannot start from one. */
const MAX_START_HALFMOVE_CLOCK = 119;

/** One played move and the position it produced. */
export interface Ply {
  /** UCI move, e.g. "h2e2". */
  readonly move: string;
  /** Side that played the move. */
  readonly side: Side;
  /** Piece taken by the move, or null. */
  readonly captured: Piece | null;
  /** True when the move put the opponent in check. */
  readonly givesCheck: boolean;
  /** Position after the move. */
  readonly board: Board;
  /** FEN of `board`, six fields. */
  readonly fen: string;
}

export interface Game {
  /** Canonical six-field FEN the game started from. */
  readonly startFen: string;
  readonly plies: readonly Ply[];
  /** Current position. */
  readonly board: Board;
  /** FEN of the current position; pass it to the engine. */
  readonly fen: string;
  readonly sideToMove: Side;
  /** True when the side to move is in check. */
  readonly inCheck: boolean;
  /** Legal UCI moves of the side to move; empty once the game is over. */
  readonly legalMoves: readonly string[];
  /** Side that resigned, or null. */
  readonly resignedBy: Side | null;
  readonly status: GameStatus;
}

/** Board of a FEN a game can start from; throws with the reason otherwise. */
function parseStartFen(fen: string): Board {
  const board = parseFen(fen);
  const errors = placementErrors(board);
  if (errors.length > 0) throw new Error(`Invalid start position: ${errors.join('; ')}`);
  if (isInCheck(board, opponent(board.sideToMove))) {
    throw new Error('Invalid start position: the side not to move is in check');
  }
  if (board.halfmoveClock > MAX_START_HALFMOVE_CLOCK) {
    throw new Error(`Invalid start position: halfmove clock above ${MAX_START_HALFMOVE_CLOCK}`);
  }
  return board;
}

/** Derives every computed field from the start position, the plies and the resignation. */
function buildGame(startFen: string, plies: readonly Ply[], resignedBy: Side | null): Game {
  const last = plies[plies.length - 1];
  const board = last?.board ?? parseFen(startFen);
  const fen = last?.fen ?? startFen;
  const inCheck = isInCheck(board, board.sideToMove);
  const moves = legalMoves(board).map(moveToUci);
  const status = evaluateStatus({
    current: board,
    positionKeys: [positionKey(startFen), ...plies.map((ply) => positionKey(ply.fen))],
    plies,
    legalMoveCount: moves.length,
    inCheck,
    resignedBy,
  });
  return {
    startFen,
    plies,
    board,
    fen,
    sideToMove: board.sideToMove,
    inCheck,
    legalMoves: status.result === 'ongoing' ? moves : [],
    resignedBy,
    status,
  };
}

/** New game from `fen` (default: the standard start position). Throws on an invalid or unplayable FEN. */
export function createGame(fen: string = START_FEN): Game {
  const board = parseStartFen(fen);
  return buildGame(toFen(board), [], null);
}

/** Plays a UCI move. Throws when the game is over, the move is malformed, or it is not legal here. */
export function playMove(game: Game, uci: string): Game {
  if (game.status.result !== 'ongoing') throw new Error(`Game is over (${game.status.reason ?? 'ended'})`);
  if (!game.legalMoves.includes(uci)) throw new Error(`Illegal move "${uci}" in ${game.fen}`);
  const move = parseUciMove(uci);
  const board = applyMove(game.board, move);
  const ply: Ply = {
    move: uci,
    side: game.sideToMove,
    captured: game.board.cells[move.to] ?? null,
    givesCheck: isInCheck(board, board.sideToMove),
    board,
    fen: toFen(board),
  };
  return buildGame(game.startFen, [...game.plies, ply], null);
}

/** Plays several UCI moves in order; throws on the first one that cannot be played. */
export function playMoves(game: Game, moves: readonly string[]): Game {
  return moves.reduce(playMove, game);
}

/**
 * Takes back the last `plies` moves (1 for one ply, 2 to give the player their move back after a bot reply).
 * Also clears a resignation, because the game resumes from an earlier position. Throws when `plies` is not an
 * integer from 1 to the number of moves played.
 */
export function undo(game: Game, plies = 1): Game {
  if (!Number.isInteger(plies) || plies < 1 || plies > game.plies.length) {
    throw new RangeError(`Cannot take back ${plies} plies from a game of ${game.plies.length}`);
  }
  return buildGame(game.startFen, game.plies.slice(0, -plies), null);
}

/** `side` resigns and loses. Either side may resign, on move or not. Throws when the game is already over. */
export function resign(game: Game, side: Side): Game {
  if (game.status.result !== 'ongoing') throw new Error(`Game is over (${game.status.reason ?? 'ended'})`);
  return buildGame(game.startFen, game.plies, side);
}
