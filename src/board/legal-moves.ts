// Legal move generation: pseudo-legal moves minus those that leave the mover in check.
// A move is legal when, afterwards, the mover's general is not attacked. Because attacksFrom treats a
// general facing the enemy general on an open file as an attack (flying general), this one test also
// rejects moves that expose the generals to each other.
// Repetition rules (perpetual check, perpetual chase) need game history and are not modeled here.

import { SQUARE_COUNT, opponent, type Board, type Move, type Piece, type Side, type Square } from './board-types.js';
import { attackersOf } from './attack-generator.js';
import { pseudoLegalMoves } from './pseudo-legal-moves.js';

/** Square of `side`'s general, or null when it is missing. */
export function findGeneral(board: Board, side: Side): Square | null {
  for (let s = 0; s < SQUARE_COUNT; s++) {
    const piece = board.cells[s];
    if (piece?.kind === 'general' && piece.side === side) return s;
  }
  return null;
}

/** True when `side`'s general is attacked by the other side (including the flying-general rule). */
export function isInCheck(board: Board, side: Side): boolean {
  const general = findGeneral(board, side);
  if (general === null) throw new Error(`Board has no ${side} general`);
  return attackersOf(board, general, opponent(side)).length > 0;
}

/** Board after playing `move` without any legality check. Counters follow FEN conventions. */
export function applyMove(board: Board, move: Move): Board {
  const mover = board.cells[move.from];
  if (!mover) throw new Error(`No piece on square ${move.from}`);
  const captured = board.cells[move.to] != null;
  const cells: (Piece | null)[] = [...board.cells];
  cells[move.to] = mover;
  cells[move.from] = null;
  return {
    cells,
    sideToMove: opponent(board.sideToMove),
    halfmoveClock: captured ? 0 : board.halfmoveClock + 1,
    fullmoveNumber: board.sideToMove === 'black' ? board.fullmoveNumber + 1 : board.fullmoveNumber,
  };
}

/** All legal moves for the side to move. */
export function legalMoves(board: Board): Move[] {
  const mover = board.sideToMove;
  return pseudoLegalMoves(board).filter((move) => !isInCheck(applyMove(board, move), mover));
}
