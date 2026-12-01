import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BOT_LEVELS, botLevel, type BotLevelId } from '../../src/bot/bot-levels.js';
import { chooseBotMove, playBotMove, type BotEngine } from '../../src/bot/choose-bot-move.js';
import { mulberry32 } from '../../src/board/rules-oracle.js';
import { createNativeTransport } from '../../src/engine/native-transport.js';
import { UciEngine, type EngineLine } from '../../src/engine/uci-engine.js';
import { START_FEN, createGame } from '../../src/game/game-record.js';

const line = (rank: number, move: string, scoreCp: number | null, mate: number | null = null): EngineLine => ({
  rank,
  move,
  scoreCp,
  mate,
  wdl: null,
  pv: [move],
});

// Twelve start-position moves with a realistic spread of scores, best first.
const SPREAD = [60, 45, 30, 10, -5, -30, -60, -100, -150, -200, -300, -500];
const SPREAD_MOVES = ['h2e2', 'b2e2', 'b0c2', 'h0g2', 'g3g4', 'c3c4', 'c0e2', 'g0e2', 'a0a1', 'i0i1', 'b2b6', 'h2h6'];
const LINES = SPREAD.map((cp, i) => line(i + 1, SPREAD_MOVES[i] ?? '', cp));

/** Share of `trials` seeded picks at `level` that equal `move`. */
function shareOf(lines: EngineLine[], id: BotLevelId, move: string, trials = 2000, seed = 1): number {
  const rng = mulberry32(seed);
  let hits = 0;
  for (let i = 0; i < trials; i++) if (chooseBotMove(lines, botLevel(id), rng) === move) hits++;
  return hits / trials;
}

describe('bot levels', () => {
  it('has six levels with Vietnamese names and rising ratings and search limits', () => {
    expect(BOT_LEVELS.map((level) => level.name)).toEqual(['Mới học', 'Tập sự', 'Trung bình', 'Khá', 'Giỏi', 'Kiện tướng']);
    expect(BOT_LEVELS.map((level) => level.rating)).toEqual([800, 1000, 1200, 1500, 1800, 2200]);
    for (let i = 1; i < BOT_LEVELS.length; i++) {
      const [weaker, stronger] = [BOT_LEVELS[i - 1], BOT_LEVELS[i]];
      expect(stronger?.depth).toBeGreaterThan(weaker?.depth ?? Infinity);
      expect(stronger?.temperature).toBeLessThan(weaker?.temperature ?? 0);
      expect(stronger?.blunderChance).toBeLessThanOrEqual(weaker?.blunderChance ?? 0);
    }
  });

  it('rejects an unknown level id', () => {
    expect(() => botLevel(7 as BotLevelId)).toThrow(RangeError);
  });
});

describe('chooseBotMove', () => {
  it('often deviates from the best line at level 1', () => {
    expect(shareOf(LINES, 1, 'h2e2')).toBeLessThan(0.5);
  });

  it('nearly always plays the best line at level 6', () => {
    expect(shareOf(LINES, 6, 'h2e2')).toBeGreaterThan(0.95);
  });

  it('plays the best line more often as the level rises', () => {
    const shares = BOT_LEVELS.map((level) => shareOf(LINES, level.id, 'h2e2'));
    for (let i = 1; i < shares.length; i++) expect(shares[i]).toBeGreaterThan(shares[i - 1] ?? 1);
  });

  it('never misses a mate in 1 above level 1', () => {
    // The mating move is ranked below a cp line so only the mate rule, not the rank, can explain picking it every time.
    const lines = [line(1, 'h2e2', 300), line(2, 'b0d0', null, 1), line(3, 'b2e2', 280)];
    for (const level of BOT_LEVELS.filter((candidate) => candidate.id > 1)) {
      expect(shareOf(lines, level.id, 'b0d0', 500)).toBe(1);
    }
  });

  it('never blunders into a forced mate when a safe candidate exists', () => {
    const lines = [line(1, 'h2e2', 10), line(2, 'b2e2', null, -3), line(3, 'b0c2', null, -1)];
    expect(shareOf(lines, 1, 'h2e2')).toBe(1);
  });

  it('only considers the first multipv lines of the level', () => {
    // Level 6 looks at two lines, so the far better third line is out of reach.
    const lines = [line(1, 'h2e2', 50), line(2, 'b2e2', 49), line(3, 'b0c2', 900)];
    expect(shareOf(lines, 6, 'b0c2', 500)).toBe(0);
  });

  it('is deterministic for a seed', () => {
    const picks = (seed: number) => {
      const rng = mulberry32(seed);
      return Array.from({ length: 50 }, () => chooseBotMove(LINES, botLevel(2), rng));
    };
    expect(picks(7)).toEqual(picks(7));
    expect(picks(7)).not.toEqual(picks(8));
  });

  it('throws when there is no line to choose from', () => {
    expect(() => chooseBotMove([], botLevel(3), Math.random)).toThrow(/No engine line/);
    expect(() => chooseBotMove([line(1, '', 0)], botLevel(3), Math.random)).toThrow(/No engine line/);
  });
});

describe('playBotMove with a stub engine', () => {
  it('searches at the level limits and picks from the result', async () => {
    const calls: unknown[] = [];
    const engine: BotEngine = {
      analyse: async (fen, options) => {
        calls.push(options);
        return { fen, depth: options.depth ?? 0, lines: LINES.slice(0, options.multipv) };
      },
    };
    const level = botLevel(6);
    const move = await playBotMove(engine, START_FEN, level, mulberry32(3));
    expect(['h2e2', 'b2e2']).toContain(move);
    expect(calls).toEqual([{ depth: level.depth, movetime: level.movetime, multipv: level.multipv }]);
  });
});

describe.skipIf(!process.env.PIKAFISH_BIN)('playBotMove with native Pikafish', () => {
  let engine: UciEngine;
  beforeAll(() => {
    engine = new UciEngine(createNativeTransport());
  });
  afterAll(() => engine.close());

  it('plays a legal move at every level', async () => {
    const legal = createGame().legalMoves;
    for (const level of BOT_LEVELS) {
      expect(legal).toContain(await playBotMove(engine, START_FEN, level, mulberry32(level.id)));
    }
  }, 30_000);

  it('finds the mate in 1 at level 2', async () => {
    expect(await playBotMove(engine, '3k5/9/9/9/9/9/9/9/9/1R2K4 w - - 0 1', botLevel(2), mulberry32(1))).toBe('b0d0');
  });
});
