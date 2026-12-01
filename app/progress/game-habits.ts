// Habit counts of finished games, for the weekly habits on the Progress page. Learn games count them at the end from the reviews made during play, when every move of the player was reviewed; Rated games run the game review after the result is saved, until a new game starts. A game whose count is still missing is reviewed when its Review opens, or from Progress (see progress-page.ts).

import { reviewGame, reviewMove, type GameReview, type MoveReview, type ReasonKind } from '../../src/coach/index.js';
import { createGame, playMove, type Game } from '../../src/game/game-record.js';
import type { Analysis } from '../engine/engine-service.js';
import { timings } from '../engine/timings.js';
import { LEARN_SEARCH } from '../play/learn-coach.js';
import { saveGameReview } from '../storage/database.js';
import type { HabitCount, StoredGame } from '../storage/storage-schema.js';

/** How many of `reviews` showed each reason, most frequent first. A move with two reasons counts once for each. */
export function habitCounts(reviews: readonly Pick<MoveReview, 'reasons'>[]): HabitCount[] {
  const counts = new Map<ReasonKind, number>();
  for (const review of reviews) for (const kind of new Set(review.reasons.map((r) => r.kind))) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return [...counts.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count);
}

/** The positions of a stored game: the start, then one per move. */
export function replayGame(game: Pick<StoredGame, 'startFen' | 'moves'>): Game[] {
  const games = [createGame(game.startFen)];
  for (const move of game.moves) {
    const last = games[games.length - 1];
    if (!last) break;
    games.push(playMove(last, move));
  }
  return games;
}

/**
 * Reviews the player's moves of a stored game. To report progress it reviews them one by one, which fills the engine's search cache, then reviewGame builds the GameReview from cached searches. Rejects with an AbortError when `signal` aborts between moves.
 */
export async function computeGameReview(game: StoredGame, { oracle, engine }: Analysis, onProgress: (done: number, total: number) => void = () => undefined, signal?: AbortSignal): Promise<GameReview> {
  const started = performance.now();
  const positions = replayGame(game);
  const own = game.moves.flatMap((move, index) => {
    const before = positions[index];
    return before?.sideToMove === game.side ? [{ before, move }] : [];
  });
  onProgress(0, own.length);
  for (const [index, { before, move }] of own.entries()) {
    if (signal?.aborted) throw new DOMException('Page left', 'AbortError');
    await reviewMove(before.fen, move, { oracle, engine, game: before, ...LEARN_SEARCH });
    onProgress(index + 1, own.length);
  }
  const review = await reviewGame(game.moves, { oracle, engine, side: game.side, ...(game.startFen ? { fen: game.startFen } : {}), ...LEARN_SEARCH });
  timings.gameReviews.push({ moves: own.length, ms: Math.round(performance.now() - started) });
  return review;
}

/** Reviews a stored game and saves the review with its habit counts. Stops with an AbortError between moves once `signal` aborts. */
export async function storeGameHabits(game: StoredGame, analysis: Analysis, signal?: AbortSignal): Promise<HabitCount[]> {
  const review = await computeGameReview(game, analysis, undefined, signal);
  if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
  const habits = habitCounts(review.reviews);
  await saveGameReview(game.id, review, habits);
  return habits;
}

/** The habit counts of a stored game: stored, else from its stored review, else null (not computed yet). */
export function storedHabits(game: Pick<StoredGame, 'habits' | 'review'>): readonly HabitCount[] | null {
  return game.habits ?? game.review?.habits.map((habit) => ({ kind: habit.kind, count: habit.plies.length })) ?? null;
}
