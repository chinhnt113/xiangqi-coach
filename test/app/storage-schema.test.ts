import { describe, expect, it } from 'vitest';
import { makeBackup, validateBackup, validateRatedGameInProgress, type LessonProgress, type PuzzleAttempt, type StoredGame } from '../../app/storage/storage-schema.js';
import { DEFAULT_RATING } from '../../src/rating/glicko2.js';

const game: StoredGame = {
  id: 'g1',
  date: '2026-12-01T10:00:00.000Z',
  side: 'red',
  level: 2,
  mode: 'rated',
  moves: ['h2e2', 'h9g7'],
  result: 'black_wins',
  reason: 'resignation',
  ratingChange: { before: 1200, after: 1150 },
};

const attempt: PuzzleAttempt = {
  id: 'a1',
  puzzleId: 'composed-double-cannon-1',
  date: '2026-12-01T10:05:00.000Z',
  outcome: 'failed',
  completed: true,
  wrongMoves: 1,
  hintsUsed: 0,
  ratingChange: { before: 1150, after: 1120 },
};

const lesson: LessonProgress = { lessonId: 'pieces-chariot-cannon', step: 3, done: false, quizCorrect: 0, updatedAt: '2026-12-01T10:10:00.000Z' };

const backup = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({
    ...makeBackup(
      {
        rating: DEFAULT_RATING,
        ratingHistory: [{ date: game.date, source: 'game', ref: 'g1', before: DEFAULT_RATING, after: { ...DEFAULT_RATING, rating: 1150 } }],
        games: [game],
        puzzleAttempts: [attempt],
        lessonProgress: [lesson],
        settings: { threatWarnings: false },
      },
      new Date('2026-12-01T11:00:00Z'),
    ),
    ...overrides,
  });

describe('validateBackup', () => {
  it('accepts an exported backup and keeps its data', () => {
    const parsed = validateBackup(backup());
    expect(parsed.games).toEqual([game]);
    expect(parsed.settings).toEqual({ threatWarnings: false });
    expect(parsed.ratingHistory[0]?.after.rating).toBe(1150);
    expect(parsed.puzzleAttempts).toEqual([attempt]);
    expect(parsed.lessonProgress).toEqual([lesson]);
    expect(parsed.version).toBe(2);
  });

  it('loads a version 1 file, written before puzzles and lessons, with no attempts and no progress', () => {
    const parsed = validateBackup(backup({ version: 1, puzzleAttempts: undefined, lessonProgress: undefined }));
    expect(parsed.games).toEqual([game]);
    expect(parsed.puzzleAttempts).toEqual([]);
    expect(parsed.lessonProgress).toEqual([]);
  });

  it('keeps valid habit counts', () => {
    const habits = [{ kind: 'ignored_threat', count: 2 }, { kind: 'ends_game', count: 1 }];
    expect(validateBackup(backup({ games: [{ ...game, habits }] })).games[0]?.habits).toEqual(habits);
  });

  it('drops a stored review instead of trusting it', () => {
    const parsed = validateBackup(backup({ games: [{ ...game, review: { reviews: 'junk' } }] }));
    expect(parsed.games[0]).not.toHaveProperty('review');
  });

  it.each([
    ['not JSON', '{', 'JSON'],
    ['another app', backup({ app: 'other' }), 'app'],
    ['a newer version', backup({ version: 3 }), 'version'],
    ['version 2 without puzzle attempts', backup({ puzzleAttempts: undefined }), 'puzzleAttempts'],
    ['a bad puzzle outcome', backup({ puzzleAttempts: [{ ...attempt, outcome: 'won' }] }), 'puzzleAttempts[0].outcome'],
    ['a fractional wrong move count', backup({ puzzleAttempts: [{ ...attempt, wrongMoves: 1.5 }] }), 'puzzleAttempts[0].wrongMoves'],
    ['duplicate attempt ids', backup({ puzzleAttempts: [attempt, attempt] }), 'puzzleAttempts'],
    ['a negative lesson step', backup({ lessonProgress: [{ ...lesson, step: -1 }] }), 'lessonProgress[0].step'],
    ['a lesson done flag that is not boolean', backup({ lessonProgress: [{ ...lesson, done: 'yes' }] }), 'lessonProgress[0].done'],
    ['duplicate lesson progress', backup({ lessonProgress: [lesson, lesson] }), 'lessonProgress'],
    ['an illegal move', backup({ games: [{ ...game, moves: ['h2e2', 'h2e2'] }] }), 'games[0].moves'],
    ['an unknown level', backup({ games: [{ ...game, level: 9 }] }), 'games[0].level'],
    ['a bad result', backup({ games: [{ ...game, result: 'ongoing' }] }), 'games[0].result'],
    ['duplicate ids', backup({ games: [game, game] }), 'id trùng'],
    ['a NaN rating', backup({ rating: { rating: 'x', rd: 50, volatility: 0.06 } }), 'rating.rating'],
    ['a bad date', backup({ exportedAt: 'yesterday' }), 'exportedAt'],
    ['missing settings', backup({ settings: null }), 'settings'],
    ['an unknown habit', backup({ games: [{ ...game, habits: [{ kind: 'sleepy', count: 1 }] }] }), 'games[0].habits[0].kind'],
    ['a zero habit count', backup({ games: [{ ...game, habits: [{ kind: 'positional', count: 0 }] }] }), 'games[0].habits[0].count'],
  ])('rejects %s', (_name, text, problem) => {
    expect(() => validateBackup(text)).toThrow(problem);
  });
});

describe('validateRatedGameInProgress', () => {
  const marker = { id: 'g2', date: '2026-12-01T12:00:00.000Z', side: 'black', level: 3, moves: ['h2e2', 'h9g7'] };

  it('accepts a marker whose moves replay', () => {
    expect(validateRatedGameInProgress(marker)).toEqual(marker);
  });

  it('rejects a marker with an illegal move', () => {
    expect(() => validateRatedGameInProgress({ ...marker, moves: ['h2e2', 'h2e2'] })).toThrow('moves');
  });
});
