// Goals of a move, read from the engine's main line: play the line, rebuild the static facts where it ends, and report what changed. The engine chose the line for both sides, so captures in it are engine-backed; everything else is a static fact about the position the line leads to.

import { opponent, parseUciMove, squareName, type Board, type PieceKind, type Side } from '../board/board-types.js';
import { applyMove, isInCheck } from '../board/legal-moves.js';
import type { RulesOracle } from '../board/rules-oracle.js';
import { pieceValue } from '../fact-sheet/material.js';
import {
  chariotsAtHome,
  chariotsInEnemyHalf,
  controlOfEnemyHalf,
  crossedSoldiers,
  discoveredChecks,
  hangingSquares,
  palaceOf,
  restrictingPins,
  type LineBlock,
} from './coach-board-facts.js';
import { pieceAt, type PieceOnSquare } from './vietnamese-notation.js';

/** The window starts at this many plies and grows past exchanges up to the maximum. */
export const PV_BASE_PLIES = 6;
export const PV_MAX_PLIES = 10;

export interface LineCapture {
  /** 1-based ply in the line. */
  readonly ply: number;
  readonly by: Side;
  readonly kind: PieceKind;
  readonly square: string;
  readonly value: number;
}

export interface BeforeAfter {
  readonly before: number;
  readonly after: number;
}

/** Everything is from the point of view of the side that plays the line's first move ("us"). */
export interface PvGoals {
  readonly side: Side;
  /** Plies read from the line. */
  readonly plies: number;
  readonly line: readonly string[];
  readonly captures: readonly LineCapture[];
  /** Points we took minus points we lost in the window (see material.ts). */
  readonly materialGain: number;
  /** Plies at which our move gives check. */
  readonly checksGiven: readonly number[];
  /** Our chariots that left their corners (negative if one went back). */
  readonly chariotsDeveloped: number;
  readonly chariotsInEnemyHalf: BeforeAfter;
  readonly crossedSoldiers: BeforeAfter;
  readonly controlOfEnemyHalf: BeforeAfter;
  readonly opponentControlOfOurHalf: BeforeAfter;
  /** Restricting pins of opponent pieces at the end that were not there at the start. */
  readonly newPinsOnOpponent: readonly LineBlock[];
  /** Discovered checks we have ready at the end that were not there at the start. */
  readonly newDiscoveredChecks: readonly LineBlock[];
  /** Restricting pins of our pieces at the end that were not there at the start: a cost. */
  readonly newPinsOnUs: readonly LineBlock[];
  /** Our pinned pieces at the start that are free at the end. */
  readonly releasedPinsOnUs: readonly LineBlock[];
  readonly opponentPalace: { readonly newWeakPoints: readonly string[]; readonly attackers: BeforeAfter };
  /** Opponent pieces hanging at the end that were not at the start. Static, not proven winnable. */
  readonly newTargetsAtEnd: readonly PieceOnSquare[];
}

const capturesAt = (boards: readonly Board[], pv: readonly string[], i: number): boolean => {
  const board = boards[i];
  const move = pv[i];
  return board !== undefined && move !== undefined && board.cells[parseUciMove(move).to] != null;
};

/**
 * Plies to read: even, so the line ends with our move due, and extended two plies at a time while the window would end inside an exchange (the last ply or the next one captures). Odd only when the line stops right after one more capture.
 */
function windowLength(boards: readonly Board[], pv: readonly string[]): number {
  const max = Math.min(pv.length, PV_MAX_PLIES);
  let n = Math.min(pv.length, PV_BASE_PLIES) & ~1;
  while ((capturesAt(boards, pv, n - 1) || capturesAt(boards, pv, n)) && n + 2 <= max) n += 2;
  return capturesAt(boards, pv, n) && n + 1 <= max ? n + 1 : n;
}

const blockKey = (b: LineBlock): string => `${b.kind}:${b.blocker.square}:${b.attacker.square}`;
const newBlocks = (before: readonly LineBlock[], after: readonly LineBlock[]): LineBlock[] => {
  const seen = new Set(before.map(blockKey));
  return after.filter((b) => !seen.has(blockKey(b)));
};
const span = (before: number, after: number): BeforeAfter => ({ before, after });

/** Goals of the line `pv` played from `start`; null when the line has fewer than two plies. Moves are not checked for legality. */
export function pvGoals(start: Board, pv: readonly string[], oracle: RulesOracle): PvGoals | null {
  if (pv.length < 2) return null;
  const us = start.sideToMove;
  const them = opponent(us);
  const boards: Board[] = [start];
  for (const move of pv.slice(0, PV_MAX_PLIES)) boards.push(applyMove(boards[boards.length - 1] ?? start, parseUciMove(move)));
  const plies = windowLength(boards, pv);
  const end = boards[plies] ?? start;

  const captures: LineCapture[] = [];
  const checksGiven: number[] = [];
  for (let i = 0; i < plies; i++) {
    const board = boards[i];
    const next = boards[i + 1];
    const uci = pv[i];
    if (!board || !next || !uci) break;
    const move = parseUciMove(uci);
    const taken = board.cells[move.to];
    if (taken) captures.push({ ply: i + 1, by: board.sideToMove, kind: taken.kind, square: squareName(move.to), value: pieceValue(taken, move.to) });
    if (board.sideToMove === us && isInCheck(next, them)) checksGiven.push(i + 1);
  }
  const materialGain = captures.reduce((sum, c) => sum + (c.by === us ? c.value : -c.value), 0);

  const palaceBefore = palaceOf(start, them, oracle);
  const palaceAfter = palaceOf(end, them, oracle);
  const weakBefore = new Set(palaceBefore.weakPoints);
  const targetsBefore = hangingSquares(start, them, oracle);
  const ourPinsAtStart = restrictingPins(start, us, oracle);
  const ourPinsAtEnd = restrictingPins(end, us, oracle);

  return {
    side: us,
    plies,
    line: pv.slice(0, plies),
    captures,
    materialGain,
    checksGiven,
    chariotsDeveloped: chariotsAtHome(start, us).length - chariotsAtHome(end, us).length,
    chariotsInEnemyHalf: span(chariotsInEnemyHalf(start, us), chariotsInEnemyHalf(end, us)),
    crossedSoldiers: span(crossedSoldiers(start, us), crossedSoldiers(end, us)),
    controlOfEnemyHalf: span(controlOfEnemyHalf(start, us), controlOfEnemyHalf(end, us)),
    opponentControlOfOurHalf: span(controlOfEnemyHalf(start, them), controlOfEnemyHalf(end, them)),
    newPinsOnOpponent: newBlocks(restrictingPins(start, them, oracle), restrictingPins(end, them, oracle)),
    newDiscoveredChecks: newBlocks(discoveredChecks(start, us), discoveredChecks(end, us)),
    newPinsOnUs: newBlocks(ourPinsAtStart, ourPinsAtEnd),
    releasedPinsOnUs: newBlocks(ourPinsAtEnd, ourPinsAtStart),
    opponentPalace: {
      newWeakPoints: palaceAfter.weakPoints.filter((square) => !weakBefore.has(square)),
      attackers: span(palaceBefore.attackersNearPalace.length, palaceAfter.attackersNearPalace.length),
    },
    // Our own hanging pieces at the end are left out: with our move due they are mostly a reply the line has not shown yet, and listing them was noise.
    newTargetsAtEnd: [...hangingSquares(end, them, oracle)].filter((square) => !targetsBefore.has(square)).map((square) => pieceAt(end, square)),
  };
}
