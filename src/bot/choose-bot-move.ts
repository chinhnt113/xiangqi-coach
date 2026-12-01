// Picks the bot's move from engine MultiPV lines according to its level (see bot-levels.ts).
//
// chooseBotMove is pure: the same lines, level and random sequence always give the same move. Pass a seeded generator such as mulberry32 from src/board/rules-oracle.ts for reproducible games and tests, or Math.random in the app.

import type { AnalyseOptions, EngineLine, EngineResult } from '../engine/uci-engine.js';
import type { BotLevel } from './bot-levels.js';

/** Uniform random number in [0, 1), e.g. Math.random or mulberry32(seed). */
export type Rng = () => number;

/** The part of UciEngine the bot needs, so tests can pass a stub. */
export interface BotEngine {
  analyse(fen: string, options: AnalyseOptions): Promise<EngineResult>;
}

/** Centipawn stand-in for a mate score: shorter wins score higher, shorter losses lower. */
const MATE_CP = 100_000;
const UCI_MOVE = /^[a-i][0-9][a-i][0-9]$/;

function lineScore(line: EngineLine): number {
  if (line.mate !== null) return line.mate > 0 ? MATE_CP - line.mate : -MATE_CP - line.mate;
  return line.scoreCp ?? 0;
}

const losesToMate = (line: EngineLine): boolean => line.mate !== null && line.mate < 0;

/** Index drawn with probability proportional to `weights`. */
function sampleIndex(weights: readonly number[], rng: Rng): number {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let threshold = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    threshold -= weights[i] ?? 0;
    if (threshold < 0) return i;
  }
  return weights.length - 1; // rounding left a sliver past the last weight
}

/**
 * The bot's move from MultiPV `lines` (scores from the side to move's view, as UciEngine.analyse returns them).
 * Only the first `level.multipv` lines count. Above level 1 a mate in 1 is always played. Otherwise, with
 * probability `level.blunderChance`, a uniformly random candidate that does not lose to a forced mate; else a
 * softmax draw over the scores at `level.temperature`. Throws when there is no line with a move, which means the
 * side to move has no legal move: check the game status before asking the bot.
 */
export function chooseBotMove(lines: readonly EngineLine[], level: BotLevel, rng: Rng): string {
  const candidates = lines.filter((line) => UCI_MOVE.test(line.move)).slice(0, level.multipv);
  const best = candidates[0];
  if (!best) throw new Error('No engine line to choose a bot move from');

  if (level.id > 1) {
    const mateInOne = candidates.find((line) => line.mate === 1);
    if (mateInOne) return mateInOne.move;
  }

  if (rng() < level.blunderChance) {
    const safe = candidates.filter((line) => !losesToMate(line));
    const pick = safe[Math.floor(rng() * safe.length)];
    if (pick) return pick.move;
  }

  const scores = candidates.map(lineScore);
  const top = Math.max(...scores);
  const weights = scores.map((score) => Math.exp((score - top) / level.temperature));
  return candidates[sampleIndex(weights, rng)]?.move ?? best.move;
}

/** Searches `fen` at the level's limits and returns the bot's UCI move. Rejects when the engine fails or the side to move has no legal move. */
export async function playBotMove(engine: BotEngine, fen: string, level: BotLevel, rng: Rng): Promise<string> {
  const result = await engine.analyse(fen, { depth: level.depth, movetime: level.movetime, multipv: level.multipv });
  return chooseBotMove(result.lines, level, rng);
}
