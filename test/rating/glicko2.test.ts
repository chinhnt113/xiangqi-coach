import { describe, expect, it } from 'vitest';
import { botLevel } from '../../src/bot/bot-levels.js';
import {
  DEFAULT_RATING,
  suggestBotLevel,
  updateFromBotGame,
  updateFromPuzzle,
  updateRating,
} from '../../src/rating/glicko2.js';

describe('updateRating', () => {
  it("reproduces Glickman's worked example", () => {
    const player = { rating: 1500, rd: 200, volatility: 0.06 };
    const result = updateRating(player, [
      { opponent: { rating: 1400, rd: 30 }, score: 1 },
      { opponent: { rating: 1550, rd: 100 }, score: 0 },
      { opponent: { rating: 1700, rd: 300 }, score: 0 },
    ]);
    // The paper rounds intermediate values and prints 1464.06 and 0.05999; full precision gives 1464.05 and 0.059996.
    expect(result.rating).toBeCloseTo(1464.06, 1);
    expect(result.rd).toBeCloseTo(151.52, 2);
    expect(result.volatility).toBeCloseTo(0.05999, 4);
  });

  it('only widens the RD in a period without games, never past 350', () => {
    const idle = updateRating({ rating: 1500, rd: 200, volatility: 0.06 }, []);
    expect(idle.rating).toBe(1500);
    expect(idle.rd).toBeCloseTo(Math.sqrt((200 / 173.7178) ** 2 + 0.06 ** 2) * 173.7178, 6);
    expect(updateRating(DEFAULT_RATING, []).rd).toBe(350);
  });

  it('rejects invalid input', () => {
    expect(() => updateRating({ ...DEFAULT_RATING, rd: 0 }, [])).toThrow(RangeError);
    expect(() => updateRating({ ...DEFAULT_RATING, volatility: -1 }, [])).toThrow(RangeError);
    expect(() => updateRating(DEFAULT_RATING, [{ opponent: { rating: 1200, rd: 50 }, score: 2 }])).toThrow(RangeError);
    expect(() => updateRating(DEFAULT_RATING, [{ opponent: { rating: NaN, rd: 50 }, score: 1 }])).toThrow(RangeError);
    expect(() => updateRating(DEFAULT_RATING, [], 0)).toThrow(RangeError);
  });
});

describe('rating helpers', () => {
  it('starts new players at 1200 / 350 / 0.06', () => {
    expect(DEFAULT_RATING).toEqual({ rating: 1200, rd: 350, volatility: 0.06 });
  });

  it('treats a bot level as an opponent at its estimated rating with RD 50', () => {
    const level = botLevel(4);
    const win = updateFromBotGame(DEFAULT_RATING, level, 1);
    expect(win).toEqual(updateRating(DEFAULT_RATING, [{ opponent: { rating: 1500, rd: 50 }, score: 1 }]));
    expect(win.rating).toBeGreaterThan(1200);
    expect(updateFromBotGame(DEFAULT_RATING, level, 0).rating).toBeLessThan(1200);
    expect(win.rd).toBeLessThan(350);
  });

  it('treats a puzzle as a game against its rating with RD 80', () => {
    const solved = updateFromPuzzle(DEFAULT_RATING, 1400, true);
    expect(solved).toEqual(updateRating(DEFAULT_RATING, [{ opponent: { rating: 1400, rd: 80 }, score: 1 }]));
    expect(updateFromPuzzle(DEFAULT_RATING, 1400, false).rating).toBeLessThan(1200);
  });

  it('suggests the strongest level at or just below the rating', () => {
    expect(suggestBotLevel(600).id).toBe(1);
    expect(suggestBotLevel(800).id).toBe(1);
    expect(suggestBotLevel(1199).id).toBe(2);
    expect(suggestBotLevel(1200).id).toBe(3);
    expect(suggestBotLevel(1799).id).toBe(4);
    expect(suggestBotLevel(2500).id).toBe(6);
    expect(() => suggestBotLevel(NaN)).toThrow(RangeError);
  });
});
