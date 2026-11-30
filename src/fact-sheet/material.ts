// Piece values and piece references shared by detectors and the fact sheet.
// Values follow the common xiangqi table: chariot 9, cannon 4.5, horse 4, advisor 2, elephant 2,
// soldier 1 before the river and 2 after. The general has no material value.

import { SQUARE_COUNT, squareName, type Board, type Piece, type Side, type Square } from '../board/board-types.js';
import { onOwnHalf } from '../board/attack-generator.js';
import { KIND_TO_LETTER } from '../board/parse-fen.js';
import type { PieceRef } from './fact-types.js';

const BASE_VALUE = { general: 0, advisor: 2, elephant: 2, horse: 4, chariot: 9, cannon: 4.5, soldier: 1 } as const;

/** Value of `piece` standing on `square`; a soldier is worth 2 once it has crossed the river. */
export function pieceValue(piece: Piece, square: Square): number {
  if (piece.kind === 'soldier' && !onOwnHalf(piece.side, square)) return 2;
  return BASE_VALUE[piece.kind];
}

/** Total material per side. */
export function materialCount(board: Board): { red: number; black: number } {
  const total: Record<Side, number> = { red: 0, black: 0 };
  for (let s = 0; s < SQUARE_COUNT; s++) {
    const piece = board.cells[s];
    if (piece) total[piece.side] += pieceValue(piece, s);
  }
  return total;
}

/** Piece reference such as "C@e2" (Red uppercase) or "n@g7" (Black lowercase). Throws on an empty square. */
export function pieceRef(board: Board, square: Square): PieceRef {
  const piece = board.cells[square];
  if (!piece) throw new Error(`No piece on ${squareName(square)}`);
  const letter = KIND_TO_LETTER[piece.kind];
  return `${piece.side === 'red' ? letter.toUpperCase() : letter}@${squareName(square)}`;
}
