// Hanging pieces: a piece (not a general) that the opponent can legally capture and that is either
// undefended or attacked by a cheaper piece. Both sides are scanned, so the fact sheet also lists what
// the side NOT to move leaves en prise. No static exchange evaluation: the engine verdict step decides
// whether a capture actually wins.

import { SQUARE_COUNT, opponent, type Board, type Move, type Side, type Square } from '../board/board-types.js';
import { attackersOf } from '../board/attack-generator.js';
import { applyMove, isInCheck, legalMoves } from '../board/legal-moves.js';
import type { Detector, DetectedFact } from '../fact-sheet/fact-types.js';
import { pieceRef, pieceValue } from '../fact-sheet/material.js';

/**
 * The same board with `side` to move, or null when that position is illegal because the other side
 * would be in check while not on move (the null-move flip is impossible then).
 */
export function boardWithSideToMove(board: Board, side: Side): Board | null {
  if (board.sideToMove === side) return board;
  const flipped: Board = { ...board, sideToMove: side };
  return isInCheck(flipped, opponent(side)) ? null : flipped;
}

/** Legal moves of `side` in `board` (flipping the side to move when needed); [] when the flip is illegal. */
export function legalMovesFor(board: Board, side: Side): Move[] {
  const sideBoard = boardWithSideToMove(board, side);
  return sideBoard === null ? [] : legalMoves(sideBoard);
}

/** Own pieces attacking `square` that may legally recapture after at least one of `captures`. */
function legalDefenders(board: Board, square: Square, side: Side, captures: readonly Move[]): Square[] {
  const attackerBoard = boardWithSideToMove(board, opponent(side));
  if (attackerBoard === null) return [];
  const recaptureFrom = new Set<Square>();
  for (const capture of captures) {
    for (const move of legalMoves(applyMove(attackerBoard, capture))) {
      if (move.to === square) recaptureFrom.add(move.from);
    }
  }
  return attackersOf(board, square, side).filter((s) => recaptureFrom.has(s));
}

export const detectHangingPieces: Detector = ({ board }) => {
  const moves: Record<Side, Move[]> = { red: legalMovesFor(board, 'red'), black: legalMovesFor(board, 'black') };
  const facts: DetectedFact[] = [];

  for (let square = 0; square < SQUARE_COUNT; square++) {
    const piece = board.cells[square];
    if (!piece || piece.kind === 'general') continue;

    const captures = moves[opponent(piece.side)].filter((m) => m.to === square);
    if (captures.length === 0) continue;

    const value = pieceValue(piece, square);
    const defenders = legalDefenders(board, square, piece.side, captures);
    const cheaperAttacker = captures.some((m) => {
      const attacker = board.cells[m.from];
      return attacker != null && pieceValue(attacker, m.from) < value;
    });
    if (defenders.length > 0 && !cheaperAttacker) continue;

    facts.push({
      type: 'hangingPiece',
      piece: pieceRef(board, square),
      side: piece.side,
      attackers: captures.map((m) => pieceRef(board, m.from)),
      defenders: defenders.map((s) => pieceRef(board, s)),
      valueAtStake: value,
      engine: { status: 'unchecked', reason: 'pending' },
    });
  }
  return facts;
};
