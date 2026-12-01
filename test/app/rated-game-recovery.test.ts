// A Rated game left in progress by a closed page is recorded at the next start.
import { describe, expect, it } from 'vitest';
import { abandonedGameRecord } from '../../app/play/rated-game-recovery.js';
import { DEFAULT_RATING } from '../../src/rating/glicko2.js';

const NOW = new Date('2026-12-01T12:30:00Z');
const marker = { id: 'g7', date: '2026-12-01T12:00:00.000Z', side: 'red' as const, level: 2 as const, moves: ['h2e2', 'h9g7'] };

describe('abandonedGameRecord', () => {
  it('records an unfinished game as the player resigning and lowers the rating', () => {
    const { game, entry } = abandonedGameRecord(marker, DEFAULT_RATING, NOW);
    expect(game).toMatchObject({ id: 'g7', mode: 'rated', side: 'red', level: 2, moves: marker.moves, result: 'black_wins', reason: 'resignation', date: NOW.toISOString() });
    expect(entry).toMatchObject({ source: 'game', ref: 'g7', before: DEFAULT_RATING });
    expect(entry.after.rating).toBeLessThan(DEFAULT_RATING.rating);
    expect(game.ratingChange).toEqual({ before: DEFAULT_RATING.rating, after: entry.after.rating });
  });

  it('makes the other side the winner when the player had Black', () => {
    const { game } = abandonedGameRecord({ ...marker, side: 'black', moves: ['h2e2', 'h9g7', 'h0g2'] }, DEFAULT_RATING, NOW);
    expect(game).toMatchObject({ result: 'red_wins', reason: 'resignation' });
  });
});
