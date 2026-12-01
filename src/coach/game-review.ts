// Reviews every move of one side (or both) in a game, then counts which mistake reasons recur: the habits worth a lesson.

import type { Side } from '../board/board-types.js';
import { createGame, playMove } from '../game/game-record.js';
import { reviewMove, type MoveGrade, type MoveReview, type ReasonKind, type ReviewOptions } from './move-review.js';

export const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

export interface GameMoveReview extends MoveReview {
  /** 1-based ply in the game. */
  readonly ply: number;
}

export interface Habit {
  readonly kind: ReasonKind;
  /** Plies where the reason appeared, in game order. */
  readonly plies: readonly number[];
  /** Full move numbers of those plies. */
  readonly moveNumbers: readonly number[];
}

export interface GameReview {
  readonly reviews: readonly GameMoveReview[];
  readonly grades: Readonly<Record<MoveGrade, number>>;
  /** Reasons by how often they recur, most frequent first. */
  readonly habits: readonly Habit[];
}

export type GameReviewOptions = ReviewOptions & {
  /** Starting position; default the standard start. */
  readonly fen?: string;
  /** Review only this side's moves; both when omitted. */
  readonly side?: Side;
};

/** Reviews `moves` (UCI) from the starting position. Throws on an illegal starting FEN or move, naming the ply. */
export async function reviewGame(moves: readonly string[], options: GameReviewOptions): Promise<GameReview> {
  const { oracle } = options;
  const start = (options.fen ?? START_FEN).trim();
  if (!oracle.isLegalFen(start)) throw new Error('Invalid xiangqi FEN for the game start');
  // The game record carries the history, so each review judges repetition and perpetual check as the game did.
  let game = createGame(start);
  const reviews: GameMoveReview[] = [];
  for (const [index, move] of moves.entries()) {
    const ply = index + 1;
    if (!game.legalMoves.includes(move)) throw new Error(`Illegal move ${move} at ply ${ply}`);
    if (!options.side || options.side === game.sideToMove) reviews.push({ ...(await reviewMove(game.fen, move, { ...options, game })), ply });
    game = playMove(game, move);
  }

  const grades: Record<MoveGrade, number> = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
  const byKind = new Map<ReasonKind, GameMoveReview[]>();
  for (const review of reviews) {
    grades[review.grade] += 1;
    for (const kind of new Set(review.reasons.map((r) => r.kind))) byKind.set(kind, [...(byKind.get(kind) ?? []), review]);
  }
  const habits = [...byKind.entries()]
    .map(([kind, list]): Habit => ({ kind, plies: list.map((r) => r.ply), moveNumbers: list.map((r) => r.moveNumber) }))
    .sort((a, b) => b.plies.length - a.plies.length);
  return { reviews, grades, habits };
}
