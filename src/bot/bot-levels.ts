// Bot strength levels. Pikafish has no UCI_Elo or Skill Level option, so each level weakens it four ways:
// - depth and movetime cap the search (whichever ends first);
// - multipv sets how many candidate moves the bot considers;
// - temperature (centipawns) is the softmax temperature over the candidates' scores: higher means weaker moves are picked more often;
// - blunderChance is the chance of ignoring the scores and picking a random candidate that does not lose to a forced mate.
//
// The ratings are design targets on the app's Glicko-2 scale, not calibrated measurements. Recalibrate them from player results once games are recorded.

export type BotLevelId = 1 | 2 | 3 | 4 | 5 | 6;

export interface BotLevel {
  readonly id: BotLevelId;
  /** Vietnamese display name. */
  readonly name: string;
  /** Estimated rating of the level, used for matchmaking and rating updates. */
  readonly rating: number;
  /** Search depth limit (plies). */
  readonly depth: number;
  /** Search time limit in milliseconds. */
  readonly movetime: number;
  /** Number of candidate moves (engine MultiPV lines) the bot chooses from. */
  readonly multipv: number;
  /** Softmax temperature in centipawns; must be positive. */
  readonly temperature: number;
  /** Probability from 0 to 1 of a random non-losing candidate instead of a score-weighted one. */
  readonly blunderChance: number;
}

export const BOT_LEVELS: readonly BotLevel[] = [
  { id: 1, name: 'Mới học', rating: 800, depth: 1, movetime: 200, multipv: 12, temperature: 300, blunderChance: 0.3 },
  { id: 2, name: 'Tập sự', rating: 1000, depth: 2, movetime: 300, multipv: 10, temperature: 180, blunderChance: 0.18 },
  { id: 3, name: 'Trung bình', rating: 1200, depth: 4, movetime: 500, multipv: 8, temperature: 100, blunderChance: 0.1 },
  { id: 4, name: 'Khá', rating: 1500, depth: 6, movetime: 800, multipv: 5, temperature: 50, blunderChance: 0.04 },
  { id: 5, name: 'Giỏi', rating: 1800, depth: 9, movetime: 1200, multipv: 3, temperature: 20, blunderChance: 0.01 },
  { id: 6, name: 'Kiện tướng', rating: 2200, depth: 14, movetime: 2000, multipv: 2, temperature: 4, blunderChance: 0 },
];

/** Level by id. Throws on an unknown id, which can only come from untyped input such as stored settings. */
export function botLevel(id: BotLevelId): BotLevel {
  const level = BOT_LEVELS.find((candidate) => candidate.id === id);
  if (!level) throw new RangeError(`Unknown bot level: ${String(id)}`);
  return level;
}
