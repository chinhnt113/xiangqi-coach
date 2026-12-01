// A Rated game left in progress by a closed page is recorded at the next start.
import { describe, expect, it } from 'vitest';
import { abandonedGame, rateBotGame } from '../../app/play/rated-game-recovery.js';
import { DEFAULT_RATING } from '../../src/rating/glicko2.js';

const NOW = new Date('2026-12-01T12:30:00Z');
const marker = { id: 'g7', date: '2026-12-01T12:00:00.000Z', side: 'red' as const, level: 2 as const, moves: ['h2e2', 'h9g7'] };

describe('abandonedGame', () => {
  it('records an unfinished game as the player resigning, which lowers the rating', () => {
    const game = abandonedGame(marker, NOW);
    expect(game).toEqual({ id: 'g7', date: NOW.toISOString(), side: 'red', level: 2, mode: 'rated', moves: marker.moves, result: 'black_wins', reason: 'resignation' });
    expect(rateBotGame(game)(DEFAULT_RATING).rating).toBeLessThan(DEFAULT_RATING.rating);
  });

  it('makes the other side the winner when the player had Black', () => {
    expect(abandonedGame({ ...marker, side: 'black', moves: ['h2e2', 'h9g7', 'h0g2'] }, NOW)).toMatchObject({ result: 'red_wins', reason: 'resignation' });
  });
});
