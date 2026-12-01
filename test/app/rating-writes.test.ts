// Rating writes decided inside the save transaction: a game is rated once whoever saves it, a puzzle only on its first try.
import { describe, expect, it } from 'vitest';
import { finishedGameWrite, puzzleAttemptWrite } from '../../app/storage/rating-writes.js';
import type { PuzzleAttempt, StoredGame } from '../../app/storage/storage-schema.js';
import { DEFAULT_RATING, type GlickoRating } from '../../src/rating/glicko2.js';

const game: StoredGame = { id: 'g1', date: '2026-12-01T10:00:00.000Z', side: 'red', level: 2, mode: 'rated', moves: ['h2e2'], result: 'black_wins', reason: 'resignation' };
const minus50 = (before: GlickoRating): GlickoRating => ({ ...before, rating: before.rating - 50 });
const stored: GlickoRating = { ...DEFAULT_RATING, rating: 1300 };

describe('finishedGameWrite', () => {
  it('rates a new game from the rating read in the transaction', () => {
    const write = finishedGameWrite(undefined, game, stored, minus50);
    expect(write?.game.ratingChange).toEqual({ before: 1300, after: 1250 });
    expect(write?.entry).toMatchObject({ source: 'game', ref: 'g1', before: stored, after: { rating: 1250 } });
  });

  it('writes nothing for a game already stored with a rating change, whoever saves it again', () => {
    const recorded = { ...game, ratingChange: { before: 1300, after: 1250 } };
    expect(finishedGameWrite(recorded, { ...game, result: 'red_wins', reason: 'checkmate' }, { ...stored, rating: 1250 }, minus50)).toBeNull();
  });

  it('saves an unrated game without a rating entry', () => {
    expect(finishedGameWrite(undefined, { ...game, mode: 'learn' }, stored)).toEqual({ game: { ...game, mode: 'learn' }, entry: null });
  });
});

describe('puzzleAttemptWrite', () => {
  const attempt: PuzzleAttempt = { id: 'a1', puzzleId: 'p1', date: '2026-12-01T10:05:00.000Z', outcome: 'solved', completed: true, wrongMoves: 0, hintsUsed: 0 };

  it('rates the first try of a puzzle from the stored rating', () => {
    const write = puzzleAttemptWrite([], attempt, stored, 1200);
    expect(write.entry).toMatchObject({ source: 'puzzle', ref: 'p1', before: stored });
    expect(write.attempt.ratingChange?.before).toBe(1300);
  });

  it('keeps the rating change of the same try saved again, and rates no later try', () => {
    const first = { ...attempt, completed: false, ratingChange: { before: 1300, after: 1310 } };
    expect(puzzleAttemptWrite([first], attempt, stored, 1200)).toEqual({ attempt: { ...attempt, ratingChange: first.ratingChange }, entry: null });
    expect(puzzleAttemptWrite([first], { ...attempt, id: 'a2' }, stored, 1200)).toEqual({ attempt: { ...attempt, id: 'a2' }, entry: null });
  });
});
