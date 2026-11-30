// FEN <-> Board conversion for xiangqi.
// Letters: K general, A advisor, B elephant, N horse, R chariot, C cannon, P soldier.
// Uppercase is Red, lowercase is Black. On input "H" (horse) and "E" (elephant) are accepted as aliases.
// FEN lists rank 9 first. Output always uses the canonical letters and the full six-field form.

import {
  FILE_COUNT,
  RANK_COUNT,
  SQUARE_COUNT,
  squareAt,
  type Board,
  type Piece,
  type PieceKind,
  type Side,
} from './board-types.js';

const LETTER_TO_KIND: Readonly<Record<string, PieceKind>> = {
  k: 'general',
  a: 'advisor',
  b: 'elephant',
  e: 'elephant',
  n: 'horse',
  h: 'horse',
  r: 'chariot',
  c: 'cannon',
  p: 'soldier',
};

export const KIND_TO_LETTER: Readonly<Record<PieceKind, string>> = {
  general: 'k',
  advisor: 'a',
  elephant: 'b',
  horse: 'n',
  chariot: 'r',
  cannon: 'c',
  soldier: 'p',
};

function parseCounter(field: string | undefined, fallback: number, name: string): number {
  if (field === undefined) return fallback;
  if (!/^\d+$/.test(field)) throw new Error(`Invalid FEN ${name}: "${field}"`);
  return Number(field);
}

function parseSide(field: string | undefined): Side {
  // "r" is a common alias for Red in xiangqi FENs.
  if (field === 'w' || field === 'r') return 'red';
  if (field === 'b') return 'black';
  throw new Error(`Invalid FEN side to move: "${field ?? ''}"`);
}

/**
 * Parse a xiangqi FEN. Requires the placement and side-to-move fields; the castling and en-passant
 * fields are ignored, the move counters default to 0 and 1. Throws on malformed input or when a side
 * does not have exactly one general. Full legality (palace placement, check) is the rules oracle's job.
 */
export function parseFen(fen: string): Board {
  const fields = fen.trim().split(/\s+/);
  const placement = fields[0] ?? '';
  const rows = placement.split('/');
  if (rows.length !== RANK_COUNT) throw new Error(`Invalid FEN: expected ${RANK_COUNT} ranks in "${fen}"`);

  const cells: (Piece | null)[] = new Array<Piece | null>(SQUARE_COUNT).fill(null);
  const generals: Record<Side, number> = { red: 0, black: 0 };

  rows.forEach((row, rowIndex) => {
    const rank = RANK_COUNT - 1 - rowIndex;
    let file = 0;
    for (const char of row) {
      if (char >= '1' && char <= '9') {
        file += Number(char);
        continue;
      }
      const kind = LETTER_TO_KIND[char.toLowerCase()];
      if (!kind) throw new Error(`Invalid FEN piece letter "${char}" in "${fen}"`);
      const square = squareAt(file, rank);
      if (square === null) throw new Error(`Invalid FEN: rank ${rank} overflows in "${fen}"`);
      const side: Side = char === char.toUpperCase() ? 'red' : 'black';
      cells[square] = { side, kind };
      if (kind === 'general') generals[side] += 1;
      file += 1;
    }
    if (file !== FILE_COUNT) throw new Error(`Invalid FEN: rank ${rank} has ${file} files in "${fen}"`);
  });

  if (generals.red !== 1 || generals.black !== 1) {
    throw new Error(`Invalid FEN: each side needs exactly one general in "${fen}"`);
  }

  return {
    cells,
    sideToMove: parseSide(fields[1]),
    halfmoveClock: parseCounter(fields[4], 0, 'halfmove clock'),
    fullmoveNumber: parseCounter(fields[5], 1, 'fullmove number'),
  };
}

/** Serialize a board to a six-field FEN in the form ffish and Pikafish print. */
export function toFen(board: Board): string {
  const rows: string[] = [];
  for (let rank = RANK_COUNT - 1; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < FILE_COUNT; file++) {
      const piece = board.cells[rank * FILE_COUNT + file];
      if (!piece) {
        empty += 1;
        continue;
      }
      if (empty > 0) row += String(empty);
      empty = 0;
      const letter = KIND_TO_LETTER[piece.kind];
      row += piece.side === 'red' ? letter.toUpperCase() : letter;
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }
  const side = board.sideToMove === 'red' ? 'w' : 'b';
  return `${rows.join('/')} ${side} - - ${board.halfmoveClock} ${board.fullmoveNumber}`;
}
