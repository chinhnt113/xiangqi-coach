import { describe, expect, it } from 'vitest';
import { makeBackup, validateBackup, type StoredGame } from '../../app/storage/storage-schema.js';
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

const backup = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({
    ...makeBackup(
      {
        rating: DEFAULT_RATING,
        ratingHistory: [{ date: game.date, source: 'game', ref: 'g1', before: DEFAULT_RATING, after: { ...DEFAULT_RATING, rating: 1150 } }],
        games: [game],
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
  });

  it('drops a stored review instead of trusting it', () => {
    const parsed = validateBackup(backup({ games: [{ ...game, review: { reviews: 'junk' } }] }));
    expect(parsed.games[0]).not.toHaveProperty('review');
  });

  it.each([
    ['not JSON', '{', 'JSON'],
    ['another app', backup({ app: 'other' }), 'app'],
    ['a newer version', backup({ version: 2 }), 'version'],
    ['an illegal move', backup({ games: [{ ...game, moves: ['h2e2', 'h2e2'] }] }), 'games[0].moves'],
    ['an unknown level', backup({ games: [{ ...game, level: 9 }] }), 'games[0].level'],
    ['a bad result', backup({ games: [{ ...game, result: 'ongoing' }] }), 'games[0].result'],
    ['duplicate ids', backup({ games: [game, game] }), 'id trùng'],
    ['a NaN rating', backup({ rating: { rating: 'x', rd: 50, volatility: 0.06 } }), 'rating.rating'],
    ['a bad date', backup({ exportedAt: 'yesterday' }), 'exportedAt'],
    ['missing settings', backup({ settings: null }), 'settings'],
  ])('rejects %s', (_name, text, problem) => {
    expect(() => validateBackup(text)).toThrow(problem);
  });
});
