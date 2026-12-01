// Glicko-2 rating system, following Mark Glickman, "Example of the Glicko-2 system" (2012), steps 1-8.
// Ratings are on the Glicko scale (new player 1500 in the paper; this app starts players at 1200). Each call to updateRating is one rating period: pass every game of that period together.

import { BOT_LEVELS, type BotLevel } from '../bot/bot-levels.js';

export interface GlickoRating {
  readonly rating: number;
  /** Rating deviation: the uncertainty of `rating`. */
  readonly rd: number;
  readonly volatility: number;
}

export interface Opponent {
  readonly rating: number;
  readonly rd: number;
}

/** One game: score 1 is a win, 0.5 a draw, 0 a loss. */
export interface GameOutcome {
  readonly opponent: Opponent;
  readonly score: number;
}

export const DEFAULT_RATING: GlickoRating = { rating: 1200, rd: 350, volatility: 0.06 };

/** System constant τ: how fast volatility may change. The paper's example uses 0.5. */
export const DEFAULT_TAU = 0.5;

/** Bot levels have a fixed estimated rating; RD 50 says that estimate is fairly certain. */
export const BOT_RD = 50;
/** Puzzle ratings are less certain than bot ratings. */
export const PUZZLE_RD = 80;

const SCALE = 173.7178;
const BASE = 1500;
const CONVERGENCE = 1e-6;
/** RD never grows past a new player's. */
const MAX_RD = 350;

function assertRating(value: Opponent, label: string): void {
  if (!Number.isFinite(value.rating)) throw new RangeError(`${label} rating must be finite, got ${value.rating}`);
  if (!(Number.isFinite(value.rd) && value.rd > 0)) throw new RangeError(`${label} RD must be positive, got ${value.rd}`);
}

const g = (phi: number): number => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const expectedScore = (mu: number, muJ: number, phiJ: number): number => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

/** Step 5: new volatility by the Illinois algorithm. */
function newVolatility(phi: number, sigma: number, delta: number, v: number, tau: number): number {
  const a = Math.log(sigma * sigma);
  const f = (x: number): number => {
    const ex = Math.exp(x);
    const d = phi * phi + v + ex;
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (tau * tau);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * tau) < 0) k++;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > CONVERGENCE) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  return Math.exp(A / 2);
}

/** Rating after one rating period. With no games only the RD grows (step 6), capped at 350. Throws on invalid input. */
export function updateRating(player: GlickoRating, games: readonly GameOutcome[], tau = DEFAULT_TAU): GlickoRating {
  assertRating(player, 'Player');
  if (!(Number.isFinite(player.volatility) && player.volatility > 0)) {
    throw new RangeError(`Volatility must be positive, got ${player.volatility}`);
  }
  if (!(Number.isFinite(tau) && tau > 0)) throw new RangeError(`tau must be positive, got ${tau}`);
  for (const game of games) {
    assertRating(game.opponent, 'Opponent');
    if (!(game.score >= 0 && game.score <= 1)) throw new RangeError(`Score must be from 0 to 1, got ${game.score}`);
  }

  // Step 2: convert to the Glicko-2 scale.
  const mu = (player.rating - BASE) / SCALE;
  const phi = player.rd / SCALE;
  const sigma = player.volatility;

  if (games.length === 0) {
    return { ...player, rd: Math.min(MAX_RD, Math.sqrt(phi * phi + sigma * sigma) * SCALE) };
  }

  // Steps 3-4: estimated variance v and improvement delta.
  let vInverse = 0;
  let deltaSum = 0;
  for (const { opponent, score } of games) {
    const muJ = (opponent.rating - BASE) / SCALE;
    const phiJ = opponent.rd / SCALE;
    const e = expectedScore(mu, muJ, phiJ);
    vInverse += g(phiJ) ** 2 * e * (1 - e);
    deltaSum += g(phiJ) * (score - e);
  }
  const v = 1 / vInverse;
  const delta = v * deltaSum;

  // Steps 5-8.
  const sigmaPrime = newVolatility(phi, sigma, delta, v, tau);
  const phiStar = Math.sqrt(phi * phi + sigmaPrime * sigmaPrime);
  const phiPrime = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muPrime = mu + phiPrime * phiPrime * deltaSum;
  return { rating: muPrime * SCALE + BASE, rd: Math.min(MAX_RD, phiPrime * SCALE), volatility: sigmaPrime };
}

/** Rating after one game against a bot level, treating the level as an opponent with its estimated rating and RD 50. */
export function updateFromBotGame(player: GlickoRating, level: BotLevel, score: 0 | 0.5 | 1): GlickoRating {
  return updateRating(player, [{ opponent: { rating: level.rating, rd: BOT_RD }, score }]);
}

/** Rating after one puzzle: solving it is a win against the puzzle's rating with RD 80, failing it a loss. */
export function updateFromPuzzle(player: GlickoRating, puzzleRating: number, solved: boolean): GlickoRating {
  return updateRating(player, [{ opponent: { rating: puzzleRating, rd: PUZZLE_RD }, score: solved ? 1 : 0 }]);
}

/** Strongest bot level whose estimated rating is at or below `rating`; the weakest level when every level is above it. */
export function suggestBotLevel(rating: number): BotLevel {
  if (Number.isNaN(rating)) throw new RangeError('Rating must be a number');
  const levels = BOT_LEVELS.filter((level) => level.rating <= rating);
  const pick = levels[levels.length - 1] ?? BOT_LEVELS[0];
  if (!pick) throw new Error('No bot levels defined');
  return pick;
}
