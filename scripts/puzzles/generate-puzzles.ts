// Build data/puzzles/puzzles.json from the three sources: openly licensed online collections, the
// composed positions in data/puzzles/composed-positions.json, and seeded self-play. Every solution line
// comes from puzzle-line.ts, the same rules `npm run puzzles:verify` checks.
// Usage: npm run puzzles:generate -- [--games 1000] [--seed 1] [--out data/puzzles/puzzles.json]
// Needs PIKAFISH_BIN and PIKAFISH_NNUE and network access for the online sources. Exit 1 on failure.

import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { createEnginePool, type EnginePool } from './engine-pool.js';
import { fetchOnlineCandidates, type OnlineCandidate } from './online-sources.js';
import { SEARCH_DEPTH, solveLine, type LineContext, type SolvedLine } from './puzzle-line.js';
import { mechanicalThemes, rate } from './puzzle-rating.js';
import { KNOWN_THEMES, MATING_PATTERNS, MATING_PATTERN_IDS, type MatingPattern, type Puzzle, type PuzzleSource } from './puzzle-types.js';
import { playGame } from './self-play.js';

const COMPOSED_PATH = 'data/puzzles/composed-positions.json';
/** Mate-in-1 imports are capped so they do not crowd out longer puzzles. */
const CHESS_TRAIN_LIMIT = 50;
const GENERATED_MAX_PLAYER_MOVES = 4;
/** Generated one-movers that only win material are mostly "take the loose piece"; keep them only when they mate. */
const GENERATED_MIN_PLAYER_MOVES_WITHOUT_MATE = 2;
/** Within one game, a new puzzle must come at least this many plies after the previous one. */
const GENERATED_MIN_PLY_GAP = 6;

type ComposedPosition = { id: string; fen: string; first: string; themes: string[]; pattern?: MatingPattern; reference: string; maxPlayerMoves?: number };
type Candidate = { id: string; fen: string; maxPlayerMoves: number; source: PuzzleSource; themes: string[]; first?: string };

function positiveInt(value: string, name: string): number {
  if (!/^\d+$/.test(value) || Number(value) < 1) throw new Error(`${name} must be a positive integer, got "${value}"`);
  return Number(value);
}

function loadComposed(): ComposedPosition[] {
  const raw: unknown = JSON.parse(readFileSync(COMPOSED_PATH, 'utf8'));
  if (!Array.isArray(raw)) throw new Error(`${COMPOSED_PATH}: expected an array`);
  return raw.map((entry: unknown, i): ComposedPosition => {
    const e = entry as Partial<ComposedPosition>;
    const ok =
      typeof e.id === 'string' && typeof e.fen === 'string' && typeof e.first === 'string' && typeof e.reference === 'string' &&
      Array.isArray(e.themes) && e.themes.every((t) => KNOWN_THEMES.has(t)) &&
      (e.pattern === undefined || MATING_PATTERN_IDS.includes(e.pattern)) &&
      (e.maxPlayerMoves === undefined || (Number.isInteger(e.maxPlayerMoves) && e.maxPlayerMoves > 0));
    if (!ok) throw new Error(`${COMPOSED_PATH} #${i}: malformed entry ${JSON.stringify(entry)}`);
    return e as ComposedPosition;
  });
}

function composedCandidate(c: ComposedPosition): Candidate {
  const pattern = c.pattern ? MATING_PATTERNS[c.pattern] : undefined;
  return {
    id: c.id,
    fen: c.fen,
    first: c.first,
    maxPlayerMoves: c.maxPlayerMoves ?? 3,
    themes: c.pattern ? [c.pattern, ...c.themes] : c.themes,
    source: {
      kind: 'composed',
      name: pattern ? `${pattern.vi} (${pattern.zh}), ${pattern.en}` : `Composed: ${c.themes.join(', ')}`,
      url: c.reference,
      ...(c.pattern ? { pattern: c.pattern } : {}),
    },
  };
}

const onlineCandidate = (c: OnlineCandidate): Candidate => ({ id: c.key, fen: c.fen, maxPlayerMoves: c.maxPlayerMoves, source: c.source, themes: [] });

/** Solve candidates in parallel; null where the position has no puzzle line. */
function solveAll(pool: EnginePool, oracle: RulesOracle, candidates: readonly Candidate[]): Promise<(SolvedLine | null)[]> {
  return pool.map(candidates, async (c, analyse) => {
    if (!oracle.isLegalFen(c.fen)) return null;
    const ctx: LineContext = { oracle, analyse: (fen, multipv) => analyse(fen, { depth: SEARCH_DEPTH, multipv }) };
    return solveLine(ctx, c.fen, c.maxPlayerMoves);
  });
}

function toPuzzle(c: Candidate, line: SolvedLine): Puzzle {
  const themes = [...new Set([...c.themes, ...mechanicalThemes(c.fen, line.solution, line.mate)])];
  return { id: c.id, fen: c.fen, solution: line.solution, themes, ...rate(c.fen, line.solution, themes, line.mate), source: c.source, mate: line.mate };
}

/** Every `step`-th item so a capped selection spreads over the whole (sorted) list. */
function spread<T>(items: readonly T[], limit: number): T[] {
  if (items.length <= limit) return [...items];
  const step = items.length / limit;
  return Array.from({ length: limit }, (_, i) => items[Math.floor(i * step)] as T);
}

async function onlinePuzzles(pool: EnginePool, oracle: RulesOracle): Promise<Puzzle[]> {
  const { chessTrain, xiangqiBench } = await fetchOnlineCandidates();
  const solveSet = async (set: OnlineCandidate[]): Promise<Puzzle[]> => {
    const candidates = set.map(onlineCandidate);
    const lines = await solveAll(pool, oracle, candidates);
    return candidates.flatMap((c, i) => (lines[i] ? [toPuzzle(c, lines[i])] : []));
  };
  const train = await solveSet(chessTrain);
  const bench = await solveSet(xiangqiBench);
  console.log(`online: chess-train ${train.length}/${chessTrain.length} pass (keeping ${Math.min(train.length, CHESS_TRAIN_LIMIT)}), XiangqiBench ${bench.length}/${xiangqiBench.length} pass`);
  return [...spread(train, CHESS_TRAIN_LIMIT), ...bench];
}

async function composedPuzzles(pool: EnginePool, oracle: RulesOracle): Promise<Puzzle[]> {
  const candidates = loadComposed().map(composedCandidate);
  const lines = await solveAll(pool, oracle, candidates);
  const failures = candidates.flatMap((c, i) => {
    const line = lines[i];
    if (!line) return [`${c.id}: no unique solution line within ${c.maxPlayerMoves} player moves`];
    return line.solution[0] === c.first ? [] : [`${c.id}: engine starts with ${line.solution[0]}, composition expects ${c.first}`];
  });
  if (failures.length > 0) throw new Error(`composed positions failed:\n  ${failures.join('\n  ')}`);
  console.log(`composed: ${candidates.length} pass`);
  return candidates.map((c, i) => toPuzzle(c, lines[i] as SolvedLine));
}

async function generatedPuzzles(pool: EnginePool, oracle: RulesOracle, games: number, seed: number): Promise<Puzzle[]> {
  const seeds = Array.from({ length: games }, (_, i) => seed + i);
  const perGame = await pool.map(seeds, async (s, analyse) => {
    const ctx: LineContext = { oracle, analyse: (fen, multipv) => analyse(fen, { depth: SEARCH_DEPTH, multipv }) };
    const found: Puzzle[] = [];
    let lastPly = -Infinity;
    for (const { fen, ply } of await playGame(s, oracle, analyse)) {
      if (ply - lastPly < GENERATED_MIN_PLY_GAP) continue;
      const line = await solveLine(ctx, fen, GENERATED_MAX_PLAYER_MOVES);
      if (!line || (!line.mate && line.solution.length < 2 * GENERATED_MIN_PLAYER_MOVES_WITHOUT_MATE - 1)) continue;
      const source: PuzzleSource = { kind: 'generated', name: `Self-play seed ${s}, ply ${ply}` };
      found.push(toPuzzle({ id: `gen-s${s}-p${ply}`, fen, maxPlayerMoves: GENERATED_MAX_PLAYER_MOVES, source, themes: [] }, line));
      lastPly = ply;
    }
    return found;
  });
  const all = perGame.flat();
  console.log(`generated: ${all.length} puzzles from ${games} games`);
  return all;
}

/** Drop later puzzles whose placement and side to move repeat an earlier one. */
function dedupe(puzzles: readonly Puzzle[]): Puzzle[] {
  const seen = new Set<string>();
  return puzzles.filter((p) => {
    const key = p.fen.split(' ').slice(0, 2).join(' ');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function summary(puzzles: readonly Puzzle[]): string {
  const count = (keys: string[]): string => {
    const m = new Map<string, number>();
    for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${k} ${n}`).join(', ');
  };
  return [
    `total ${puzzles.length}`,
    `by source: ${count(puzzles.map((p) => p.source.kind))}`,
    `by difficulty: ${count(puzzles.map((p) => String(p.difficulty)))}`,
    `by theme: ${count(puzzles.flatMap((p) => p.themes))}`,
  ].join('\n');
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { games: { type: 'string', default: '1000' }, seed: { type: 'string', default: '1' }, out: { type: 'string', default: 'data/puzzles/puzzles.json' } } });
  const games = positiveInt(values.games, '--games');
  const seed = positiveInt(values.seed, '--seed');
  const oracle = createRulesOracle(await loadFfishNode());
  const pool = createEnginePool();
  try {
    const composed = await composedPuzzles(pool, oracle);
    const online = await onlinePuzzles(pool, oracle);
    const generated = await generatedPuzzles(pool, oracle, games, seed);
    const puzzles = dedupe([...composed, ...online, ...generated]);
    writeFileSync(values.out, `[\n${puzzles.map((p) => JSON.stringify(p)).join(',\n')}\n]\n`);
    console.log(`wrote ${values.out}\n${summary(puzzles)}`);
  } finally {
    pool.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
