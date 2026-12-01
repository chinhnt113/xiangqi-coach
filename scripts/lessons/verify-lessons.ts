// Verify data/lessons/lessons.json: the engine-free contract checks (lesson-schema.ts), then native Pikafish on every move step of the tactics, mates and endgames lessons and on every quiz item.
// Usage: npm run lessons:verify -- [--file data/lessons/lessons.json] [--depth 18]
// Needs PIKAFISH_BIN and PIKAFISH_NNUE (see README, Engine). The default depth is 18: at depth 16 and below Pikafish misses some short mates in the minor-piece endgames and reports a slower mate as its best move.
//
// Engine rules, all scores from the mover's point of view:
// - Each accepted move scores within 50 cp of the best move found, or, when the best move mates, mates at most one move slower.
// - The engine's best move is one of the accepted moves.
// - Every quiz position of a mates lesson is a forced mate for the side to move.
// A move is scored by searching the position after it, so the best move and every accepted move are measured the same way.
// Exit codes: 0 all checks pass, 1 a check fails, 2 bad arguments, unreadable file or engine failure.

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createNativeTransport } from '../../src/engine/native-transport.js';
import { UciEngine } from '../../src/engine/uci-engine.js';
import { createGame, playMove } from '../../src/game/game-record.js';
import { formatScore, scoreRank, withinTolerance, type MoverScore } from './score-tolerance.js';
import { positionRefs, validateLessons, type Lesson, type LessonModule, type PositionRef } from './lesson-schema.js';

const MIN_DEPTH = 14;
const ENGINE_CHECKED_MODULES: readonly LessonModule[] = ['tactics', 'mates', 'endgames'];

function readArgs(): { file: string; depth: number } {
  const { values } = parseArgs({
    options: {
      file: { type: 'string', default: 'data/lessons/lessons.json' },
      depth: { type: 'string', default: '18' },
    },
  });
  const depth = Number(values.depth);
  if (!/^\d+$/.test(values.depth) || depth < MIN_DEPTH || depth > 40) throw new Error(`--depth must be an integer from ${MIN_DEPTH} to 40, got "${values.depth}"`);
  return { file: values.file, depth };
}

function createScorer(engine: UciEngine, depth: number) {
  const cache = new Map<string, Promise<MoverScore>>();
  /** Score of `move` for the side playing it, from a search of the position after it. */
  const scoreMove = (fen: string, move: string): Promise<MoverScore> => {
    const key = `${fen}|${move}`;
    let pending = cache.get(key);
    if (!pending) {
      pending = (async (): Promise<MoverScore> => {
        const child = playMove(createGame(fen), move);
        // No legal reply: xiangqi counts that as a loss for the side to move, checkmate or not.
        if (child.legalMoves.length === 0) return { mate: 1, cp: null };
        const line = (await engine.analyse(child.fen, { depth, multipv: 1 })).lines[0];
        if (!line) throw new Error(`engine returned no line for ${child.fen}`);
        if (line.mate !== null) return { mate: line.mate < 0 ? -line.mate + 1 : -line.mate, cp: null };
        return { mate: null, cp: line.scoreCp === null ? null : -line.scoreCp };
      })();
      cache.set(key, pending);
    }
    return pending;
  };
  return { scoreMove };
}

async function checkPosition(ref: PositionRef, engine: UciEngine, depth: number, scorer: ReturnType<typeof createScorer>): Promise<string[]> {
  const problems: string[] = [];
  const root = await engine.analyse(createGame(ref.fen).fen, { depth, multipv: 1 });
  const top = root.lines[0];
  if (!top) return [`${ref.where}: engine returned no line`];
  if (ref.isQuiz && ref.lesson.module === 'mates' && !(top.mate !== null && top.mate > 0)) {
    problems.push(`${ref.where}: quiz position is not a forced mate (engine: ${top.mate !== null ? `mate ${top.mate}` : `${top.scoreCp} cp`})`);
  }
  const moves = [...new Set([top.move, ...ref.accept])];
  const scores = new Map<string, MoverScore>();
  for (const move of moves) scores.set(move, await scorer.scoreMove(ref.fen, move));
  const reference = [...scores.values()].reduce((a, b) => (scoreRank(b) > scoreRank(a) ? b : a));
  for (const move of ref.accept) {
    const score = scores.get(move)!;
    if (!withinTolerance(reference, score)) problems.push(`${ref.where}: accepted ${move} scores ${formatScore(score)}, best found ${formatScore(reference)}`);
  }
  if (!ref.accept.includes(top.move)) {
    problems.push(`${ref.where}: engine best ${top.move} (${formatScore(scores.get(top.move)!)}) is not accepted [${ref.accept.join(', ')}]`);
  }
  return problems;
}

async function main(): Promise<number> {
  let args: { file: string; depth: number };
  let lessons: Lesson[];
  try {
    args = readArgs();
    const raw: unknown = JSON.parse(readFileSync(args.file, 'utf8'));
    const errors = validateLessons(raw);
    if (errors.length > 0) {
      console.error(`Lesson file ${args.file} breaks the contract:\n  ${errors.join('\n  ')}`);
      return 1;
    }
    // validateLessons has checked every field of every lesson.
    lessons = raw as Lesson[];
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }

  const refs = positionRefs(lessons).filter((ref) => ref.isQuiz || ENGINE_CHECKED_MODULES.includes(ref.lesson.module));
  console.log(`${lessons.length} lessons pass the contract checks; engine-checking ${refs.length} positions at depth ${args.depth}`);

  let engine: UciEngine;
  try {
    engine = new UciEngine(createNativeTransport(), { depthTimeoutMs: 120_000 });
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
  try {
    const scorer = createScorer(engine, args.depth);
    const problems: string[] = [];
    for (const ref of refs) {
      const found = await checkPosition(ref, engine, args.depth, scorer);
      console.log(`${found.length === 0 ? 'ok  ' : 'FAIL'} ${ref.where}`);
      problems.push(...found);
    }
    if (problems.length > 0) {
      console.error(`\n${problems.length} engine check(s) failed:\n  ${problems.join('\n  ')}`);
      return 1;
    }
    console.log(`All ${refs.length} engine checks pass.`);
    return 0;
  } catch (error) {
    console.error(`Engine run failed: ${(error as Error).message}`);
    return 2;
  } finally {
    engine.close();
  }
}

process.exitCode = await main();
