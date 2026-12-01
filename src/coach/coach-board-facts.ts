// Static facts the coach reads from any board, including positions inside an engine line: hanging pieces, pins that restrict a piece, discovered checks, chariots at home, square control and checking moves. They reuse the repository's detectors and attack generator.

import {
  SQUARE_COUNT,
  fileOf,
  opponent,
  parseSquareName,
  rankOf,
  squareName,
  type Board,
  type Piece,
  type PieceKind,
  type Side,
  type Square,
} from '../board/board-types.js';
import { attackersOf, attacksFrom, onOwnHalf } from '../board/attack-generator.js';
import { applyMove, findGeneral, isInCheck } from '../board/legal-moves.js';
import { toFen } from '../board/parse-fen.js';
import { pseudoLegalTargets } from '../board/pseudo-legal-moves.js';
import type { RulesOracle } from '../board/rules-oracle.js';
import { detectHangingPieces, legalMovesFor } from '../detectors/hanging-pieces.js';
import { detectLinePins } from '../detectors/line-pins.js';
import { detectPalaceSafety } from '../detectors/palace-safety.js';
import type { Detector, DetectedFact, PalaceSafetyFact, PinFact } from '../fact-sheet/fact-types.js';
import { pieceAt, pieceOfRef, type PieceOnSquare } from './vietnamese-notation.js';

/** A piece standing between an attacker and a general. `kind` is the repository's pin kind. */
export interface LineBlock {
  readonly kind: PinFact['kind'];
  /** The blocking piece. */
  readonly blocker: PieceOnSquare;
  /** The piece that would attack the general once the blocker leaves. */
  readonly attacker: PieceOnSquare;
}

const HOME_CORNERS: Readonly<Record<Side, readonly string[]>> = { red: ['a0', 'i0'], black: ['a9', 'i9'] };

function detect(detector: Detector, board: Board, oracle: RulesOracle): DetectedFact[] {
  return detector({ fen: toFen(board), board, oracle });
}

/** Squares of `side`'s hanging pieces (see detectors/hanging-pieces.ts). */
export function hangingSquares(board: Board, side: Side, oracle: RulesOracle): Set<string> {
  const squares = new Set<string>();
  for (const fact of detect(detectHangingPieces, board, oracle)) {
    if (fact.type === 'hangingPiece' && fact.side === side) squares.add(pieceOfRef(fact.piece).square);
  }
  return squares;
}

/** Palace safety of `side` (see detectors/palace-safety.ts). */
export function palaceOf(board: Board, side: Side, oracle: RulesOracle): Omit<PalaceSafetyFact, 'id'> {
  const fact = detect(detectPalaceSafety, board, oracle).find((f) => f.type === 'palaceSafety' && f.side === side);
  if (!fact || fact.type !== 'palaceSafety') throw new Error(`No palace fact for ${side}`);
  return fact;
}

/**
 * True when every move of the blocker stays on the line it blocks, so the block restricts nothing: an uncrossed soldier on the central file in front of a cannon is the common case. Horse legs have no such line.
 */
function blockRestrictsNothing(board: Board, kind: PinFact['kind'], blocker: Square, attacker: Square): boolean {
  if (kind === 'horseLeg') return false;
  const lineOf = fileOf(blocker) === fileOf(attacker) ? fileOf : rankOf;
  return pseudoLegalTargets(board, blocker).every((to) => lineOf(to) === lineOf(blocker));
}

/** Pins of `side`'s pieces against their own general that actually restrict the pinned piece. */
export function restrictingPins(board: Board, side: Side, oracle: RulesOracle): LineBlock[] {
  const out: LineBlock[] = [];
  for (const fact of detect(detectLinePins, board, oracle)) {
    if (fact.type !== 'pin') continue;
    const blocker = pieceOfRef(fact.pinned);
    const attacker = pieceOfRef(fact.pinner);
    if (blocker.side !== side) continue;
    if (blockRestrictsNothing(board, fact.kind, parseSquareName(blocker.square), parseSquareName(attacker.square))) continue;
    out.push({ kind: fact.kind, blocker, attacker });
  }
  return out;
}

const DISCOVERING_KINDS = new Set<PieceKind>(['chariot', 'cannon', 'horse']);

/**
 * Discovered checks `side` has ready: one of `side`'s pieces stands where moving it away lets another of `side`'s pieces attack the enemy general. Found the same way as pins, by lifting the piece and diffing the general's attackers.
 */
export function discoveredChecks(board: Board, side: Side): LineBlock[] {
  const general = findGeneral(board, opponent(side));
  if (general === null) return [];
  const attackingNow = new Set(attackersOf(board, general, side));
  const out: LineBlock[] = [];
  for (let square = 0; square < SQUARE_COUNT; square++) {
    const piece = board.cells[square];
    if (!piece || piece.side !== side || piece.kind === 'general') continue;
    const cells: (Piece | null)[] = [...board.cells];
    cells[square] = null;
    for (const from of attackersOf({ ...board, cells }, general, side)) {
      const attacker = board.cells[from];
      if (attackingNow.has(from) || !attacker || !DISCOVERING_KINDS.has(attacker.kind)) continue;
      const kind = attacker.kind === 'horse' ? 'horseLeg' : 'line';
      if (blockRestrictsNothing(board, kind, square, from)) continue;
      out.push({ kind, blocker: pieceAt(board, square), attacker: pieceAt(board, from) });
    }
  }
  return out;
}

/** `side`'s chariots still on their starting corners. */
export function chariotsAtHome(board: Board, side: Side): PieceOnSquare[] {
  return HOME_CORNERS[side]
    .map((name) => ({ name, piece: board.cells[parseSquareName(name)] }))
    .filter(({ piece }) => piece?.kind === 'chariot' && piece.side === side)
    .map(({ name }) => ({ square: name, side, kind: 'chariot' as const }));
}

/** `side`'s chariots standing in the opponent's half. */
export function chariotsInEnemyHalf(board: Board, side: Side): number {
  return board.cells.filter((p, s) => p?.side === side && p.kind === 'chariot' && !onOwnHalf(side, s)).length;
}

/** `side`'s soldiers across the river. */
export function crossedSoldiers(board: Board, side: Side): number {
  return board.cells.filter((p, s) => p?.side === side && p.kind === 'soldier' && !onOwnHalf(side, s)).length;
}

/** Squares in the opponent's half that `side` controls: squares where one of its pieces could capture (a cannon controls the squares beyond its screen). */
export function controlOfEnemyHalf(board: Board, side: Side): number {
  const controlled = new Set<Square>();
  board.cells.forEach((piece, from) => {
    if (piece?.side !== side) return;
    for (const to of attacksFrom(board, from)) if (!onOwnHalf(side, to)) controlled.add(to);
  });
  return controlled.size;
}

/** Legal moves of `side` that give check, in UCI. When `side` is not to move, the side to move is flipped first; that is impossible (empty list) when the other side is in check. */
export function checkingMoves(board: Board, side: Side): string[] {
  const enemy = opponent(side);
  const flipped = board.sideToMove === side ? board : { ...board, sideToMove: side };
  return legalMovesFor(board, side)
    .filter((move) => isInCheck(applyMove(flipped, move), enemy))
    .map((move) => squareName(move.from) + squareName(move.to));
}
