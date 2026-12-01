// Mechanical themes and the difficulty/rating estimate of a puzzle. Pure board code, no engine.
//
// Rating = 600 + 250 per player move + 15 per plausible forcing move in the start position (captures
// and checks, capped at 20: each is a candidate a learner has to rule out) + theme bonuses for moves
// learners overlook (a quiet first move, a sacrifice, a discovered check) + 50 for a material (non-mate)
// finish, clamped to 800..2000. Difficulty buckets the rating.

import { fileOf, opponent, parseUciMove, rankOf, type Board, type Side, type Square } from '../../src/board/board-types.js';
import { attackersOf, attacksFrom } from '../../src/board/attack-generator.js';
import { applyMove, findGeneral, isInCheck, legalMoves } from '../../src/board/legal-moves.js';
import { parseFen } from '../../src/board/parse-fen.js';
import { pieceValue } from '../../src/fact-sheet/material.js';
import type { Puzzle } from './puzzle-types.js';

const FORK_TARGETS = new Set(['general', 'chariot', 'cannon', 'horse']);

/** Squares strictly between two squares on one file or rank; empty when they do not share a line. */
function between(a: Square, b: Square): Square[] {
  const [fa, ra, fb, rb] = [fileOf(a), rankOf(a), fileOf(b), rankOf(b)];
  if (fa !== fb && ra !== rb) return [];
  const df = Math.sign(fb - fa);
  const dr = Math.sign(rb - ra);
  const out: Square[] = [];
  for (let f = fa + df, r = ra + dr; f !== fb || r !== rb; f += df, r += dr) out.push(r * 9 + f);
  return out;
}

/** Legal moves of the side to move that capture or give check. */
export function forcingMoveCount(board: Board): number {
  const them = opponent(board.sideToMove);
  return legalMoves(board).filter((m) => board.cells[m.to] != null || isInCheck(applyMove(board, m), them)).length;
}

/** Themes read off the first move and the result: check, capture, quiet-move, discovered-check, cannon-screen, fork, sacrifice, mate/mateInN or material. */
export function mechanicalThemes(fen: string, solution: readonly string[], mate: boolean): string[] {
  const board = parseFen(fen);
  const player: Side = board.sideToMove;
  const them = opponent(player);
  const first = parseUciMove(solution[0] as string);
  const mover = board.cells[first.from];
  const captured = board.cells[first.to];
  if (!mover) throw new Error(`no piece on the first move's square in ${fen}`);
  const after = applyMove(board, first);
  const themes: string[] = [];

  const check = isInCheck(after, them);
  if (check) themes.push('check');
  if (captured) themes.push('capture');
  if (!check && !captured) themes.push('quiet-move');
  // A check by another piece than the mover: either the mover became a cannon's screen, or it unmasked a line.
  const general = findGeneral(after, them);
  if (general !== null) {
    for (const attacker of attackersOf(after, general, player)) {
      if (attacker === first.to) continue;
      const screened = after.cells[attacker]?.kind === 'cannon' && between(attacker, general).includes(first.to);
      themes.push(screened ? 'cannon-screen' : 'discovered-check');
    }
  }
  const forked = attacksFrom(after, first.to).filter((s) => {
    const p = after.cells[s];
    return p?.side === them && FORK_TARGETS.has(p.kind);
  });
  if (forked.length >= 2) themes.push('fork');
  // A sacrifice: the opponent's reply takes the moved piece, and it was worth clearly more than what it took.
  const capturedValue = captured ? pieceValue(captured, first.to) : 0;
  const reply = solution[1] === undefined ? null : parseUciMove(solution[1]);
  if (reply?.to === first.to && pieceValue(mover, first.to) >= capturedValue + 2) themes.push('sacrifice');

  if (mate) themes.push('mate', `mateIn${(solution.length + 1) / 2}`);
  else themes.push('material');
  return [...new Set(themes)];
}

export function rate(fen: string, solution: readonly string[], themes: readonly string[], mate: boolean): Pick<Puzzle, 'rating' | 'difficulty'> {
  const playerMoves = (solution.length + 1) / 2;
  const forcing = Math.min(20, forcingMoveCount(parseFen(fen)));
  const bonus = (themes.includes('quiet-move') ? 150 : 0) + (themes.includes('sacrifice') ? 100 : 0) + (themes.includes('discovered-check') ? 50 : 0);
  const raw = 600 + 250 * playerMoves + 15 * forcing + bonus + (mate ? 0 : 50);
  const rating = Math.max(800, Math.min(2000, Math.round(raw / 10) * 10));
  const difficulty = rating < 925 ? 1 : rating < 1100 ? 2 : rating < 1350 ? 3 : rating < 1650 ? 4 : 5;
  return { rating, difficulty };
}
