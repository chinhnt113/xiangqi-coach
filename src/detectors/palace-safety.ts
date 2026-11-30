// Palace safety, one fact per side. For each of the 9 palace points it counts the enemy pieces that attack
// the point and the own pieces that defend it, using attack geometry only (legality is not required, so a
// pinned defender still counts). The general defends the palace points next to it; a piece standing on a
// point does not defend that point. A point attacked by more pieces than defend it is a weak point.

import { SQUARE_COUNT, opponent, squareName, type Board, type Side, type Square } from '../board/board-types.js';
import { attackersOf, inPalace } from '../board/attack-generator.js';
import { findGeneral, isInCheck } from '../board/legal-moves.js';
import { pieceRef } from '../fact-sheet/material.js';
import type { DetectedFact, Detector, PalacePoint, PieceRef } from '../fact-sheet/fact-types.js';

/** The 9 palace squares of `side`, sorted by square name (d0, d1, d2, e0, ...). */
function palaceSquares(side: Side): Square[] {
  const squares: Square[] = [];
  for (let s = 0; s < SQUARE_COUNT; s++) if (inPalace(side, s)) squares.push(s);
  return squares.sort((a, b) => squareName(a).localeCompare(squareName(b)));
}

function countKind(board: Board, side: Side, kind: 'advisor' | 'elephant'): number {
  return board.cells.filter((piece) => piece?.side === side && piece.kind === kind).length;
}

function palaceSafety(board: Board, side: Side): DetectedFact {
  const general = findGeneral(board, side);
  if (general === null) throw new Error(`Board has no ${side} general`);
  const enemy = opponent(side);
  const points: PalacePoint[] = [];
  const weakPoints: string[] = [];
  const nearPalace = new Set<PieceRef>();

  for (const square of palaceSquares(side)) {
    const attackers = attackersOf(board, square, enemy);
    const defenders = attackersOf(board, square, side).length;
    const name = squareName(square);
    points.push({ square: name, attackers: attackers.length, defenders });
    if (attackers.length > defenders) weakPoints.push(name);
    for (const attacker of attackers) nearPalace.add(pieceRef(board, attacker));
  }

  return {
    type: 'palaceSafety',
    side,
    general: pieceRef(board, general),
    advisors: countKind(board, side, 'advisor'),
    elephants: countKind(board, side, 'elephant'),
    inCheck: isInCheck(board, side),
    points,
    weakPoints,
    attackersNearPalace: [...nearPalace].sort(),
  };
}

/** Red's palace first, then Black's. */
export const detectPalaceSafety: Detector = ({ board }) => [palaceSafety(board, 'red'), palaceSafety(board, 'black')];
