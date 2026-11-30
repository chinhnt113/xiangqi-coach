// Pseudo-legal move generation: piece geometry only, self-check and facing generals ignored.
// legal-moves.ts filters these down to legal moves.

import { SQUARE_COUNT, offsetSquare, opponent, type Board, type Move, type Square } from './board-types.js';
import { ORTHOGONAL_STEPS, attacksFrom } from './attack-generator.js';

/** Empty squares along each orthogonal ray up to the first piece (cannon quiet moves). */
function quietSlides(board: Board, from: Square): Square[] {
  const result: Square[] = [];
  for (const [df, dr] of ORTHOGONAL_STEPS) {
    for (let s = offsetSquare(from, df, dr); s !== null && board.cells[s] == null; s = offsetSquare(s, df, dr)) {
      result.push(s);
    }
  }
  return result;
}

/** Pseudo-legal destinations for the piece on `from`, whichever side it belongs to. */
export function pseudoLegalTargets(board: Board, from: Square): Square[] {
  const piece = board.cells[from];
  if (!piece) return [];
  const attacks = attacksFrom(board, from);

  switch (piece.kind) {
    case 'cannon':
      // Cannons move like chariots but capture only over a screen.
      return [...quietSlides(board, from), ...attacks.filter((t) => board.cells[t]?.side === opponent(piece.side))];
    case 'general':
      // The flying-general "attack" is not a move; only one-step palace moves are.
      return attacks.filter((t) => isAdjacent(from, t) && board.cells[t]?.side !== piece.side);
    default:
      return attacks.filter((t) => board.cells[t]?.side !== piece.side);
  }
}

/** All pseudo-legal moves for the side to move. */
export function pseudoLegalMoves(board: Board): Move[] {
  const moves: Move[] = [];
  for (let from = 0; from < SQUARE_COUNT; from++) {
    if (board.cells[from]?.side !== board.sideToMove) continue;
    for (const to of pseudoLegalTargets(board, from)) moves.push({ from, to });
  }
  return moves;
}

function isAdjacent(a: Square, b: Square): boolean {
  return ORTHOGONAL_STEPS.some(([df, dr]) => offsetSquare(a, df, dr) === b);
}
