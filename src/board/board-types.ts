// Core board types and square helpers.
// Coordinates follow Pikafish UCI: files a..i (0..8) from Red's left, ranks 0..9 from Red's back rank.
// Square index = rank * 9 + file, so a0 = 0, i0 = 8, a9 = 81, i9 = 89.

export type Side = 'red' | 'black';

export type PieceKind = 'general' | 'advisor' | 'elephant' | 'horse' | 'chariot' | 'cannon' | 'soldier';

export interface Piece {
  readonly side: Side;
  readonly kind: PieceKind;
}

/** Square index 0..89. */
export type Square = number;

export interface Board {
  /** 90 cells indexed by Square; null means empty. */
  readonly cells: readonly (Piece | null)[];
  readonly sideToMove: Side;
  readonly halfmoveClock: number;
  readonly fullmoveNumber: number;
}

export interface Move {
  readonly from: Square;
  readonly to: Square;
}

export const FILE_COUNT = 9;
export const RANK_COUNT = 10;
export const SQUARE_COUNT = FILE_COUNT * RANK_COUNT;

const FILE_LETTERS = 'abcdefghi';

export function opponent(side: Side): Side {
  return side === 'red' ? 'black' : 'red';
}

export function fileOf(square: Square): number {
  return square % FILE_COUNT;
}

export function rankOf(square: Square): number {
  return Math.floor(square / FILE_COUNT);
}

/** Square at (file, rank), or null when off the board. */
export function squareAt(file: number, rank: number): Square | null {
  if (file < 0 || file >= FILE_COUNT || rank < 0 || rank >= RANK_COUNT) return null;
  return rank * FILE_COUNT + file;
}

/** Square reached by stepping (df, dr) from `square`, or null when off the board. */
export function offsetSquare(square: Square, df: number, dr: number): Square | null {
  return squareAt(fileOf(square) + df, rankOf(square) + dr);
}

/** UCI name of a square, e.g. 40 -> "e4". */
export function squareName(square: Square): string {
  if (!Number.isInteger(square) || square < 0 || square >= SQUARE_COUNT) {
    throw new RangeError(`Square out of range: ${square}`);
  }
  return `${FILE_LETTERS[fileOf(square)]}${rankOf(square)}`;
}

/** Parse a UCI square name such as "e4". Throws on anything else. */
export function parseSquareName(name: string): Square {
  const match = /^([a-i])([0-9])$/.exec(name);
  if (!match || match[1] === undefined || match[2] === undefined) {
    throw new Error(`Invalid square name: "${name}"`);
  }
  return Number(match[2]) * FILE_COUNT + FILE_LETTERS.indexOf(match[1]);
}

export function moveToUci(move: Move): string {
  return squareName(move.from) + squareName(move.to);
}

/** Parse a Pikafish-style UCI move such as "h2e2". Throws on anything else. */
export function parseUciMove(uci: string): Move {
  if (uci.length !== 4) throw new Error(`Invalid UCI move: "${uci}"`);
  return { from: parseSquareName(uci.slice(0, 2)), to: parseSquareName(uci.slice(2)) };
}
