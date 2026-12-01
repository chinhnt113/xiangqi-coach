// The engine rules every puzzle must satisfy, shared by the generator (which builds solution lines) and
// the verifier (which replays them). Both search at the same depth and MultiPV, and every search starts
// from a cleared hash on a single-threaded engine, so the generator and the verifier see the same moves.
//
// Rules for a solution line, player to move first:
// - every player move is the engine's best (MultiPV 2) and beats the second-best by MIN_GAP_CP or more,
//   or it is the only mating move (the second-best does not mate);
// - every opponent reply is the engine's best (MultiPV 1);
// - the line ends on a player move that either mates (the opponent has no legal move, which loses in
//   xiangqi) or leaves the player MIN_MATERIAL_GAIN points of material up on the starting balance, both
//   right after the move and after the engine's best reply to it.

import type { RulesOracle } from '../../src/board/rules-oracle.js';
import { parseFen } from '../../src/board/parse-fen.js';
import { materialCount } from '../../src/fact-sheet/material.js';
import type { EngineLine, EngineResult } from '../../src/engine/uci-engine.js';

export const SEARCH_DEPTH = 16;
export const MIN_GAP_CP = 200;
export const MIN_MATERIAL_GAIN = 2;

/** One engine search at SEARCH_DEPTH. */
export type Analyse = (fen: string, multipv: 1 | 2) => Promise<EngineResult>;
export type LineContext = { analyse: Analyse; oracle: RulesOracle };

const MATE_CP = 100_000;

/** Line score as centipawns, mates mapped far beyond any evaluation (shorter mates score higher). */
export function lineValue(line: Pick<EngineLine, 'scoreCp' | 'mate'>): number {
  if (line.mate !== null) return line.mate > 0 ? MATE_CP - line.mate : -MATE_CP - line.mate;
  return line.scoreCp ?? 0;
}

/** Why the engine result does not make `move` the unique best move, or null when it does. */
export function uniqueBestError(result: Pick<EngineResult, 'lines'>, move: string): string | null {
  const [best, second] = result.lines;
  if (!best) return 'engine returned no line';
  if (best.move !== move) return `engine prefers ${best.move} over ${move}`;
  if (!second) return null; // the only legal move
  const bestMates = best.mate !== null && best.mate > 0;
  const secondMates = second.mate !== null && second.mate > 0;
  if (bestMates) return secondMates ? `${second.move} also mates (mate ${second.mate})` : null;
  const gap = lineValue(best) - lineValue(second);
  return gap >= MIN_GAP_CP ? null : `${move} beats ${second.move} by only ${gap} cp`;
}

/** Material of `player` minus material of the other side. */
export function materialBalance(fen: string, player: 'red' | 'black'): number {
  const count = materialCount(parseFen(fen));
  return player === 'red' ? count.red - count.black : count.black - count.red;
}

const play = (ctx: LineContext, fen: string, move: string): string => ctx.oracle.playMoves(fen, [move]);
const isOver = (ctx: LineContext, fen: string): boolean => ctx.oracle.legalMoves(fen).length === 0;

/** Engine's best reply in `fen`, or null when the side to move has no legal move. */
async function bestReply(ctx: LineContext, fen: string): Promise<string | null> {
  if (isOver(ctx, fen)) return null;
  const move = (await ctx.analyse(fen, 1)).lines[0]?.move;
  if (!move) throw new Error(`engine returned no move for ${fen}`);
  return move;
}

/** Material gain of the line end, the lower of "right after the last move" and "after the best reply". Null when the opponent is mated. */
async function endGain(ctx: LineContext, startFen: string, endFen: string): Promise<number | null> {
  const player = parseFen(startFen).sideToMove;
  const start = materialBalance(startFen, player);
  const reply = await bestReply(ctx, endFen);
  if (reply === null) return null;
  const afterReply = play(ctx, endFen, reply);
  return Math.min(materialBalance(endFen, player), materialBalance(afterReply, player)) - start;
}

export type SolvedLine = { solution: string[]; mate: boolean; firstScore: EngineLine };

/**
 * Build the solution line of `fen` by following the engine. Returns null when some player move is not
 * uniquely best or the line does not reach mate or a material win within `maxPlayerMoves`.
 * A forced mate the budget can reach is followed to the end instead of stopping at a material win.
 */
export async function solveLine(ctx: LineContext, fen: string, maxPlayerMoves: number): Promise<SolvedLine | null> {
  const solution: string[] = [];
  let firstScore: EngineLine | undefined;
  let pos = fen;
  for (let k = 0; k < maxPlayerMoves; k++) {
    if (isOver(ctx, pos)) return null;
    const result = await ctx.analyse(pos, 2);
    const best = result.lines[0];
    if (!best || uniqueBestError(result, best.move) !== null) return null;
    firstScore ??= best;
    solution.push(best.move);
    pos = play(ctx, pos, best.move);
    const gain = await endGain(ctx, fen, pos);
    if (gain === null) return { solution, mate: true, firstScore };
    const mateInBudget = best.mate !== null && best.mate > 0 && best.mate <= maxPlayerMoves - k;
    if (!mateInBudget && gain >= MIN_MATERIAL_GAIN) return { solution, mate: false, firstScore };
    const reply = await bestReply(ctx, pos);
    if (reply === null) return null; // unreachable: endGain returned a number, so a reply exists
    solution.push(reply);
    pos = play(ctx, pos, reply);
  }
  return null;
}

/** Every rule the stored puzzle breaks. Empty when the puzzle passes. */
export async function verifyLine(ctx: LineContext, fen: string, solution: readonly string[], mate: boolean): Promise<string[]> {
  if (!ctx.oracle.isLegalFen(fen)) return [`illegal FEN ${fen}`];
  if (solution.length % 2 === 0) return ['solution must end on a player move'];
  let pos = fen;
  for (let i = 0; i < solution.length; i++) {
    const move = solution[i] as string;
    if (!ctx.oracle.legalMoves(pos).includes(move)) return [`move ${i + 1} ${move} is illegal`];
    if (i % 2 === 0) {
      const error = uniqueBestError(await ctx.analyse(pos, 2), move);
      if (error) return [`player move ${i / 2 + 1}: ${error}`];
    } else {
      const reply = await bestReply(ctx, pos);
      if (reply !== move) return [`reply ${move} is not the engine's best (${reply ?? 'none'})`];
    }
    pos = play(ctx, pos, move);
    if (i < solution.length - 1 && isOver(ctx, pos)) return [`game ends after move ${i + 1}, before the solution does`];
  }
  const gain = await endGain(ctx, fen, pos);
  if (gain === null) return mate ? [] : ['line mates but mate is false'];
  if (mate) return ['mate is true but the line does not mate'];
  return gain >= MIN_MATERIAL_GAIN ? [] : [`line wins only ${gain} points of material`];
}
