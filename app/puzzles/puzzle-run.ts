// Puzzle rules the solver page follows, as pure functions over the puzzle data and the game record, so they are tested without a browser or an engine.
//
// Scoring (first try of a puzzle only, see savePuzzleAttempt): a solve with no wrong move and no hint is a win against the puzzle's rating; a wrong move or a hint makes the try a loss, as on lichess. The outcome is fixed at the first wrong move or hint, so leaving the page afterwards cannot undo it. Later tries are saved but leave the rating alone.

import { parseUciMove } from '../../src/board/board-types.js';
import { moveToVietnamese } from '../../src/coach/index.js';
import { plainPieceName } from '../../src/coach/vietnamese-notation.js';
import type { Game } from '../../src/game/game-record.js';
import { playMove } from '../../src/game/game-record.js';
import type { Puzzle } from '../../scripts/puzzles/puzzle-types.js';
import type { PuzzleAttempt } from '../storage/storage-schema.js';

export type MoveCheck =
  | { readonly kind: 'wrong' }
  /** `reply` is the opponent's scripted answer, or null when this move finishes the puzzle. */
  | { readonly kind: 'correct'; readonly reply: string | null };

function wins(game: Game, uci: string): boolean {
  const after = playMove(game, uci);
  return after.status.result === (game.sideToMove === 'red' ? 'red_wins' : 'black_wins');
}

/**
 * Checks the player's move at `step` (an index into `puzzle.solution`, always a player move). The solution move is right; any other move that mates on the spot also finishes the puzzle, since a mate cannot be wrong.
 */
export function checkPuzzleMove(puzzle: Pick<Puzzle, 'solution'>, game: Game, step: number, uci: string): MoveCheck {
  const expected = puzzle.solution[step];
  if (expected === undefined) return { kind: 'wrong' };
  if (uci === expected) return { kind: 'correct', reply: puzzle.solution[step + 1] ?? null };
  return wins(game, uci) ? { kind: 'correct', reply: null } : { kind: 'wrong' };
}

/** Rating outcome of a try. */
export function attemptOutcome(wrongMoves: number, hintsUsed: number): PuzzleAttempt['outcome'] {
  return wrongMoves === 0 && hintsUsed === 0 ? 'solved' : 'failed';
}

export type PuzzleStatus = 'solved' | 'completed' | 'failed';

/** Best status per puzzle: solved cleanly at least once, finished with help, or tried and left unfinished. */
export function puzzleStatuses(attempts: readonly PuzzleAttempt[]): Map<string, PuzzleStatus> {
  const rank: Record<PuzzleStatus, number> = { failed: 0, completed: 1, solved: 2 };
  const statuses = new Map<string, PuzzleStatus>();
  for (const attempt of attempts) {
    const status: PuzzleStatus = attempt.outcome === 'solved' && attempt.completed ? 'solved' : attempt.completed ? 'completed' : 'failed';
    const current = statuses.get(attempt.puzzleId);
    if (!current || rank[status] > rank[current]) statuses.set(attempt.puzzleId, status);
  }
  return statuses;
}

/** The untried puzzle whose rating is closest to the player's (file order breaks ties); else the closest unfinished one; null when every puzzle is done. */
export function suggestPuzzle<P extends Pick<Puzzle, 'id' | 'rating'>>(puzzles: readonly P[], rating: number, statuses: ReadonlyMap<string, PuzzleStatus>): P | null {
  const closest = (pool: readonly P[]): P | null =>
    pool.reduce<P | null>((best, p) => (best === null || Math.abs(p.rating - rating) < Math.abs(best.rating - rating) ? p : best), null);
  return closest(puzzles.filter((p) => !statuses.has(p.id))) ?? closest(puzzles.filter((p) => statuses.get(p.id) === 'failed'));
}

/** The engine's best answer to a wrong move, from the opponent's side: `mate` > 0 means the opponent mates in that many moves, < 0 that the player still mates. */
export interface Refutation {
  readonly move: string;
  readonly mate: number | null;
}

export interface WrongMoveFeedback {
  readonly text: string;
  /** The refuting reply, to draw as an arrow. */
  readonly arrows: readonly string[];
}

/**
 * Why a wrong move fails, in Vietnamese notation. With an engine answer: the reply that refutes it. Without one, only what the board shows for certain: the moved piece can be taken, or a mating puzzle got a move that does not check.
 */
export function wrongMoveFeedback(puzzle: Pick<Puzzle, 'mate'>, after: Game, wrongMove: string, refutation: Refutation | null): WrongMoveFeedback {
  const base = 'Chưa phải đáp án.';
  if (refutation && after.legalMoves.includes(refutation.move)) {
    const reply = moveToVietnamese(after.board, refutation.move);
    if (refutation.mate !== null && refutation.mate < 0) {
      return { text: `${base} Nước này vẫn thắng nhưng chậm hơn: bài này có đường chiếu bí nhanh hơn.`, arrows: [] };
    }
    const taken = after.board.cells[parseUciMove(refutation.move).to];
    const consequence =
      refutation.mate !== null && refutation.mate > 0 ? `, rồi chiếu bí bạn sau ${refutation.mate} nước` : taken ? ` và ăn ${plainPieceName(taken)}` : '';
    const lost = puzzle.mate ? ' Thế chiếu bí không còn nữa.' : '';
    return { text: `${base} Đối phương sẽ đáp ${reply}${consequence}.${lost}`, arrows: [refutation.move] };
  }
  const recapture = after.legalMoves.find((move) => move.slice(2, 4) === wrongMove.slice(2, 4));
  const moved = after.board.cells[parseUciMove(wrongMove).to];
  if (recapture && moved) {
    return { text: `${base} Đối phương ăn được ${plainPieceName(moved)} bằng nước ${moveToVietnamese(after.board, recapture)}.`, arrows: [recapture] };
  }
  if (puzzle.mate && !after.inCheck) {
    return { text: `${base} Nước này không chiếu nên đối phương có thời gian chống đỡ.`, arrows: [] };
  }
  return { text: base, arrows: [] };
}
