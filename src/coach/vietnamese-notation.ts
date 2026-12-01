// Vietnamese move notation and piece names, the way Vietnamese books and club boards write them.
//
// A move is piece, file, action, number: Red's h2e2 is "Pháo 2 bình 5", Black's b9c7 is "Mã 2 tiến 3". Each player counts the files 1 to 9 from their own right hand. tiến moves forward, thoái back, bình sideways. Straight movers give the distance for tiến and thoái; horse, elephant and advisor give the destination file. Two same pieces on one file are trước and sau (three: trước, giữa, sau).
//
// Notes name a piece by kind and colour ("pháo đỏ"). Only when one note mentions two pieces of the same kind and side does each get its file ("pháo đỏ cột 2"), so the text never needs a square name.

import {
  fileOf,
  parseSquareName,
  parseUciMove,
  rankOf,
  squareName,
  type Board,
  type PieceKind,
  type Side,
  type Square,
} from '../board/board-types.js';
import { applyMove } from '../board/legal-moves.js';
import { KIND_TO_LETTER } from '../board/parse-fen.js';
import type { PieceRef } from '../fact-sheet/fact-types.js';

export const PIECE_VI: Readonly<Record<PieceKind, string>> = {
  general: 'Tướng',
  advisor: 'Sĩ',
  elephant: 'Tượng',
  horse: 'Mã',
  chariot: 'Xe',
  cannon: 'Pháo',
  soldier: 'Tốt',
};

export const SIDE_VI: Readonly<Record<Side, string>> = { red: 'đỏ', black: 'đen' };

/** A piece as a note mentions it. `square` is a UCI square name, used for highlighting only, never in text. */
export interface PieceOnSquare {
  readonly square: string;
  readonly side: Side;
  readonly kind: PieceKind;
}

/** Pieces that move diagonally name the destination file instead of a distance. */
const DIAGONAL = new Set<PieceKind>(['horse', 'elephant', 'advisor']);
const ORDER_LABELS: Readonly<Record<number, readonly string[]>> = { 2: ['trước', 'sau'], 3: ['trước', 'giữa', 'sau'] };

const LETTER_TO_KIND = new Map<string, PieceKind>(
  (Object.entries(KIND_TO_LETTER) as [PieceKind, string][]).map(([kind, letter]) => [letter, kind]),
);

/** File number 1..9 counted from `side`'s right hand. */
export function vietnameseFile(file: number, side: Side): number {
  return side === 'red' ? 9 - file : file + 1;
}

/** The piece on `square`; throws on an empty square. */
export function pieceAt(board: Board, square: Square | string): PieceOnSquare {
  const index = typeof square === 'string' ? parseSquareName(square) : square;
  const piece = board.cells[index];
  if (!piece) throw new Error(`No piece on ${squareName(index)}`);
  return { square: squareName(index), side: piece.side, kind: piece.kind };
}

/** A fact sheet piece reference such as "C@e2" as a mention. Throws on a malformed reference. */
export function pieceOfRef(ref: PieceRef): PieceOnSquare {
  const [letter = '', square = ''] = ref.split('@');
  const kind = LETTER_TO_KIND.get(letter.toLowerCase());
  if (!kind || letter.length !== 1) throw new Error(`Invalid piece reference: "${ref}"`);
  return { square: squareName(parseSquareName(square)), side: letter === letter.toUpperCase() ? 'red' : 'black', kind };
}

/** Squares of `side`'s pieces of `kind` on `file`, most advanced first. */
function sameOnFile(board: Board, side: Side, kind: PieceKind, file: number): Square[] {
  const found: Square[] = [];
  board.cells.forEach((piece, square) => {
    if (piece?.side === side && piece.kind === kind && fileOf(square) === file) found.push(square);
  });
  const ahead = side === 'red' ? -1 : 1;
  return found.sort((a, b) => (rankOf(a) - rankOf(b)) * ahead);
}

/** The file number, or trước/giữa/sau when same pieces share the file. Advisors and elephants never need it: their direction already tells them apart. */
function whichPiece(board: Board, from: Square, side: Side, kind: PieceKind): string {
  const file = String(vietnameseFile(fileOf(from), side));
  if (kind === 'advisor' || kind === 'elephant') return file;
  const same = sameOnFile(board, side, kind, fileOf(from));
  // ponytail: four or more soldiers on one file fall back to the file number.
  return ORDER_LABELS[same.length]?.[same.indexOf(from)] ?? file;
}

/** One move in Vietnamese notation, e.g. "Pháo 2 bình 5". Throws when `from` is empty. */
export function moveToVietnamese(board: Board, uci: string): string {
  const { from, to } = parseUciMove(uci);
  const { side, kind } = pieceAt(board, from);
  const forward = (rankOf(to) - rankOf(from)) * (side === 'red' ? 1 : -1);
  const action = forward > 0 ? 'tiến' : forward < 0 ? 'thoái' : 'bình';
  const number = forward === 0 || DIAGONAL.has(kind) ? vietnameseFile(fileOf(to), side) : Math.abs(forward);
  return `${PIECE_VI[kind]} ${whichPiece(board, from, side, kind)} ${action} ${number}`;
}

/** Moves played from `board`, each with the side that plays it and what it takes: "đỏ Xe 7 tiến 5 (ăn mã), đen Tướng 5 tiến 1". */
export function lineToVietnamese(board: Board, moves: readonly string[]): string {
  const out: string[] = [];
  let current = board;
  for (const uci of moves) {
    const move = parseUciMove(uci);
    const taken = current.cells[move.to];
    out.push(`${SIDE_VI[current.sideToMove]} ${moveToVietnamese(current, uci)}${taken ? ` (ăn ${PIECE_VI[taken.kind].toLowerCase()})` : ''}`);
    current = applyMove(current, move);
  }
  return out.join(', ');
}

/** "pháo đỏ", the plain name of a piece. */
export function plainPieceName(piece: Pick<PieceOnSquare, 'side' | 'kind'>): string {
  return `${PIECE_VI[piece.kind].toLowerCase()} ${SIDE_VI[piece.side]}`;
}

/**
 * Names every piece one note mentions, so pieces of the same kind and side can be told apart: each of them gets its file from its owner's side ("pháo đỏ cột 2"), plus trước/sau when they share a file. Returns a lookup by mention.
 */
export function pieceNamer(mentions: readonly PieceOnSquare[]): (piece: PieceOnSquare) => string {
  const groups = new Map<string, Set<string>>();
  for (const piece of mentions) {
    const key = `${piece.side}:${piece.kind}`;
    const squares = groups.get(key) ?? new Set<string>();
    squares.add(piece.square);
    groups.set(key, squares);
  }
  return (piece) => {
    const plain = plainPieceName(piece);
    const squares = [...(groups.get(`${piece.side}:${piece.kind}`) ?? [])];
    if (squares.length < 2) return plain;
    const file = fileOf(parseSquareName(piece.square));
    const label = `${plain} cột ${vietnameseFile(file, piece.side)}`;
    const sharing = squares.map(parseSquareName).filter((s) => fileOf(s) === file);
    if (sharing.length < 2) return label;
    const ahead = piece.side === 'red' ? -1 : 1;
    sharing.sort((a, b) => (rankOf(a) - rankOf(b)) * ahead);
    const order = ORDER_LABELS[sharing.length]?.[sharing.indexOf(parseSquareName(piece.square))];
    return order ? `${label} ${order}` : label;
  };
}
