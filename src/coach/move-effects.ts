// What one move does right away, by diffing static facts before and after it. Hanging pieces come from the repository's detector, so "rescues" and "new targets" are static: the engine verdicts in the fact sheet decide whether a capture really wins.

import { opponent, parseUciMove, squareName, type Board, type PieceKind } from '../board/board-types.js';
import { applyMove, isInCheck } from '../board/legal-moves.js';
import { parseFen } from '../board/parse-fen.js';
import { pseudoLegalTargets } from '../board/pseudo-legal-moves.js';
import type { RulesOracle } from '../board/rules-oracle.js';
import { hangingSquares } from './coach-board-facts.js';

export interface FreedPiece {
  /** Square of the freed piece (it did not move). */
  readonly square: string;
  readonly kind: PieceKind;
  /** Squares it gained. */
  readonly gain: number;
}

export interface MoveEffects {
  readonly move: string;
  /** Kind of the moving piece. */
  readonly piece: PieceKind;
  /** Kind of the captured piece, or null. */
  readonly captures: PieceKind | null;
  readonly givesCheck: boolean;
  /** Own pieces that hung before the move and no longer do; squares before the move. */
  readonly rescues: readonly string[];
  /** Enemy pieces that hang after the move and did not before. */
  readonly newTargets: readonly string[];
  /** Own pieces that hang after the move and did not before; squares after the move. */
  readonly leavesHanging: readonly string[];
  /** First move of a horse, elephant, advisor, chariot or cannon off its starting square. */
  readonly develops: boolean;
  /** Own pieces (not the mover, not the general) that gain at least FREES_MIN squares: a soldier off a horse's leg, a piece out of a chariot's way. */
  readonly frees: readonly FreedPiece[];
}

/** A move frees a piece when that piece gains at least this many squares to move to. */
export const FREES_MIN = 2;

const START = parseFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w');

/** Effects of `uci` played in `board`. The move is not checked for legality; callers pass engine or oracle moves. */
export function moveEffects(board: Board, uci: string, oracle: RulesOracle): MoveEffects {
  const move = parseUciMove(uci);
  const mover = board.cells[move.from];
  if (!mover) throw new Error(`No piece on ${uci.slice(0, 2)} for move ${uci}`);
  const us = mover.side;
  const them = opponent(us);
  const after = applyMove(board, move);
  const from = squareName(move.from);
  const to = squareName(move.to);

  const oursBefore = hangingSquares(board, us, oracle);
  const oursAfter = hangingSquares(after, us, oracle);
  const theirsBefore = hangingSquares(board, them, oracle);
  const theirsAfter = hangingSquares(after, them, oracle);

  const frees: FreedPiece[] = [];
  board.cells.forEach((piece, square) => {
    if (piece?.side !== us || piece.kind === 'general' || square === move.from) return;
    const gain = pseudoLegalTargets(after, square).length - pseudoLegalTargets(board, square).length;
    if (gain >= FREES_MIN) frees.push({ square: squareName(square), kind: piece.kind, gain });
  });

  const home = START.cells[move.from];
  // ponytail: "develops" means leaving the starting square; a piece that went home and out again counts twice. Fine for openings.
  const develops = mover.kind !== 'soldier' && mover.kind !== 'general' && home?.kind === mover.kind && home.side === us;

  return {
    move: uci,
    piece: mover.kind,
    captures: board.cells[move.to]?.kind ?? null,
    givesCheck: isInCheck(after, them),
    // A hanging piece is rescued when it stops hanging, wherever it now stands.
    rescues: [...oursBefore].filter((square) => !oursAfter.has(square === from ? to : square)),
    newTargets: [...theirsAfter].filter((square) => !theirsBefore.has(square)),
    leavesHanging: [...oursAfter].filter((square) => !oursBefore.has(square === to ? from : square)),
    develops,
    frees,
  };
}
