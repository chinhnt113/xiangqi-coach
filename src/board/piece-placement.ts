// Squares and counts a xiangqi piece can ever reach. The rules oracle (ffish) accepts some FENs that break
// these, for example a black elephant on c7, and Pikafish exits on such a FEN instead of analysing it.
// isLegalFen therefore checks placement too, so a bad position fails validation instead of crashing the engine.

import { SQUARE_COUNT, fileOf, parseSquareName, rankOf, squareName, type Board, type PieceKind, type Side, type Square } from './board-types.js';
import { inPalace } from './attack-generator.js';

const squares = (names: string): ReadonlySet<Square> => new Set(names.split(' ').map(parseSquareName));

const ELEPHANT_SQUARES: Record<Side, ReadonlySet<Square>> = {
  red: squares('c0 g0 a2 e2 i2 c4 g4'),
  black: squares('c9 g9 a7 e7 i7 c5 g5'),
};

const ADVISOR_SQUARES: Record<Side, ReadonlySet<Square>> = {
  red: squares('d0 f0 e1 d2 f2'),
  black: squares('d9 f9 e8 d7 f7'),
};

const MAX_COUNT: Record<PieceKind, number> = { general: 1, advisor: 2, elephant: 2, horse: 2, chariot: 2, cannon: 2, soldier: 5 };

/** A soldier never stands behind its starting rank, and before the river only on the files it starts on (a, c, e, g, i). */
function soldierSquareOk(side: Side, square: Square): boolean {
  const rank = rankOf(square);
  const homeRanks = side === 'red' ? [3, 4] : [5, 6];
  const behindStart = side === 'red' ? rank < 3 : rank > 6;
  if (behindStart) return false;
  return !homeRanks.includes(rank) || fileOf(square) % 2 === 0;
}

function squareOk(kind: PieceKind, side: Side, square: Square): boolean {
  switch (kind) {
    case 'general':
      return inPalace(side, square);
    case 'advisor':
      return ADVISOR_SQUARES[side].has(square);
    case 'elephant':
      return ELEPHANT_SQUARES[side].has(square);
    case 'soldier':
      return soldierSquareOk(side, square);
    default:
      return true;
  }
}

/** Human-readable placement problems; an empty list means every piece stands where it could legally be. */
export function placementErrors(board: Board): string[] {
  const errors: string[] = [];
  const counts = new Map<string, number>();
  for (let square = 0; square < SQUARE_COUNT; square++) {
    const piece = board.cells[square];
    if (!piece) continue;
    if (!squareOk(piece.kind, piece.side, square)) errors.push(`${piece.side} ${piece.kind} cannot stand on ${squareName(square)}`);
    const key = `${piece.side} ${piece.kind}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [key, count] of counts) {
    const kind = key.split(' ')[1] as PieceKind;
    if (count > MAX_COUNT[kind]) errors.push(`too many pieces: ${count} x ${key}`);
  }
  return errors;
}
