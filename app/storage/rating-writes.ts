// What a save that changes the rating writes, decided from the records read inside the same IndexedDB transaction. Pure, so the rules are tested without a database: a finished game is rated at most once whoever saves it (the game's own page, the start-up recovery of an abandoned game, another tab), and a puzzle changes the rating only on its first try. Both start from the rating stored at that moment, so a save in another tab between a read and a write is never overwritten.

import { updateFromPuzzle, type GlickoRating } from '../../src/rating/glicko2.js';
import type { PuzzleAttempt, RatingEntry, StoredGame } from './storage-schema.js';

/** Turns the stored rating into the rating after a game. */
export type RateGame = (before: GlickoRating) => GlickoRating;

/**
 * The write for a finished game: the game, with its rating change and history entry when `rate` is given. Null when the stored record of the same id already has a rating change: that game is recorded and rated, and nothing is written again.
 */
export function finishedGameWrite(existing: StoredGame | undefined, game: StoredGame, before: GlickoRating, rate?: RateGame): { game: StoredGame; entry: RatingEntry | null } | null {
  if (existing?.ratingChange) return null;
  if (!rate) return { game, entry: null };
  const after = rate(before);
  return {
    game: { ...game, ratingChange: { before: before.rating, after: after.rating } },
    entry: { date: game.date, source: 'game', ref: game.id, before, after },
  };
}

/**
 * The write for a puzzle try, given every stored try. The first try of a puzzle updates the rating from `before` and adds a 'puzzle' history entry; a later save of the same try keeps its rating change; other tries change nothing.
 */
export function puzzleAttemptWrite(all: readonly PuzzleAttempt[], attempt: PuzzleAttempt, before: GlickoRating, puzzleRating: number, now = new Date()): { attempt: PuzzleAttempt; entry: RatingEntry | null } {
  const existing = all.find((a) => a.id === attempt.id);
  if (existing) return { attempt: existing.ratingChange ? { ...attempt, ratingChange: existing.ratingChange } : attempt, entry: null };
  if (all.some((a) => a.puzzleId === attempt.puzzleId)) return { attempt, entry: null };
  const after = updateFromPuzzle(before, puzzleRating, attempt.outcome === 'solved');
  return {
    attempt: { ...attempt, ratingChange: { before: before.rating, after: after.rating } },
    entry: { date: now.toISOString(), source: 'puzzle', ref: attempt.puzzleId, before, after },
  };
}
