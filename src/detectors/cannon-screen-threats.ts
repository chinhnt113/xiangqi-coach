// Cannon screen threats for both sides' cannons, read along each of the four rays from the cannon.
// - direct: the first piece on the ray is a screen (either side) and the second is an enemy piece,
//   so the cannon can capture it now. A general target means the cannon gives check.
// - latent: the first two pieces stand between the cannon and an enemy third piece, and one of the two
//   is the cannon owner's piece with a legal move off the line; moving it opens a direct threat
//   (a discovered cannon attack). One fact per qualifying moving piece.
// A square lies on exactly one ray from the cannon, so a latent target is never also a direct target
// of the same cannon.

import { fileOf, offsetSquare, rankOf, type Board, type Move, type Side, type Square } from '../board/board-types.js';
import { ORTHOGONAL_STEPS } from '../board/attack-generator.js';
import type { Detector, DetectedFact } from '../fact-sheet/fact-types.js';
import { pieceRef } from '../fact-sheet/material.js';
import { boardWithSideToMove, legalMovesFor } from './hanging-pieces.js';

const UNCHECKED = { status: 'unchecked', reason: 'pending' } as const;

/** Occupied squares along one ray from `from`, nearest first, at most `limit` of them. */
function piecesOnRay(board: Board, from: Square, df: number, dr: number, limit: number): Square[] {
  const found: Square[] = [];
  for (let s = offsetSquare(from, df, dr); s !== null && found.length < limit; s = offsetSquare(s, df, dr)) {
    if (board.cells[s] != null) found.push(s);
  }
  return found;
}

/** True when `piece` has a legal move that leaves the line (file when dr != 0, rank otherwise). */
function canLeaveLine(moves: readonly Move[], piece: Square, alongFile: boolean): boolean {
  const lineOf = alongFile ? fileOf : rankOf;
  return moves.some((m) => m.from === piece && lineOf(m.to) !== lineOf(piece));
}

export const detectCannonScreenThreats: Detector = ({ board }) => {
  // Legal moves per cannon owner, computed lazily (only sides that own a cannon with a latent line).
  const movesCache = new Map<Side, Move[]>();
  const movesOf = (side: Side): Move[] => {
    let moves = movesCache.get(side);
    if (moves === undefined) movesCache.set(side, (moves = legalMovesFor(board, side)));
    return moves;
  };
  const facts: DetectedFact[] = [];

  board.cells.forEach((cannon, from) => {
    if (cannon?.kind !== 'cannon') return;
    const isEnemy = (s: Square): boolean => board.cells[s]?.side !== cannon.side;
    const isGeneral = (s: Square): boolean => board.cells[s]?.kind === 'general';
    const attacker = pieceRef(board, from);

    for (const [df, dr] of ORTHOGONAL_STEPS) {
      const [first, second, third] = piecesOnRay(board, from, df, dr, 3);
      if (first === undefined || second === undefined) continue;

      // A direct threat must be a legal capture now (a pinned cannon has none). Checks are kept, and so is
      // every capture when the side to move is in check, because the null-move flip has no legal moves then.
      const canCapture = (to: Square): boolean =>
        isGeneral(to) ||
        boardWithSideToMove(board, cannon.side) === null ||
        movesOf(cannon.side).some((m) => m.from === from && m.to === to);
      if (isEnemy(second) && canCapture(second)) {
        facts.push({
          type: 'cannonThreat',
          kind: 'direct',
          attacker,
          target: pieceRef(board, second),
          screen: pieceRef(board, first),
          screenOwner: isEnemy(first) ? 'enemy' : 'own',
          targetsGeneral: isGeneral(second),
          engine: UNCHECKED,
        });
      }

      if (third === undefined || !isEnemy(third)) continue;
      for (const [moving, screen] of [[first, second], [second, first]] as const) {
        if (isEnemy(moving) || !canLeaveLine(movesOf(cannon.side), moving, dr !== 0)) continue;
        facts.push({
          type: 'cannonThreat',
          kind: 'latent',
          attacker,
          target: pieceRef(board, third),
          screen: pieceRef(board, screen),
          screenOwner: isEnemy(screen) ? 'enemy' : 'own',
          movingPiece: pieceRef(board, moving),
          targetsGeneral: isGeneral(third),
          engine: UNCHECKED,
        });
      }
    }
  });
  return facts;
};
