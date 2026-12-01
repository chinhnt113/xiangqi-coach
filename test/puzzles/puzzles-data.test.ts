// The puzzle set must stay loadable without an engine: schema, size, coverage of the mating patterns,
// legal FENs and legal solution lines under the repo's rules, and a mate flag that matches the board.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { rate } from '../../scripts/puzzles/puzzle-rating.js';
import { MATING_PATTERN_IDS, puzzleSchemaErrors, type Puzzle } from '../../scripts/puzzles/puzzle-types.js';

const raw: unknown = JSON.parse(readFileSync(new URL('../../data/puzzles/puzzles.json', import.meta.url), 'utf8'));
let oracle: RulesOracle;

beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

describe('data/puzzles/puzzles.json', () => {
  it('is an array of schema-valid puzzles with unique ids', () => {
    expect(Array.isArray(raw)).toBe(true);
    const list = raw as unknown[];
    expect(list.flatMap((p, i) => puzzleSchemaErrors(p, i))).toEqual([]);
    const ids = (list as Puzzle[]).map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  const puzzles = raw as Puzzle[];

  it('holds at least 200 puzzles from all three source kinds', () => {
    expect(puzzles.length).toBeGreaterThanOrEqual(200);
    for (const kind of ['online', 'composed', 'generated'] as const) {
      expect(puzzles.filter((p) => p.source.kind === kind).length, kind).toBeGreaterThan(0);
    }
  });

  it('has at least 3 composed puzzles per mating pattern', () => {
    for (const pattern of MATING_PATTERN_IDS) {
      const count = puzzles.filter((p) => p.source.kind === 'composed' && p.source.pattern === pattern).length;
      expect(count, pattern).toBeGreaterThanOrEqual(3);
    }
  });

  it('has legal FENs and legal solution lines, and mate is true exactly when the line ends in mate', () => {
    const errors: string[] = [];
    for (const p of puzzles) {
      if (!oracle.isLegalFen(p.fen)) {
        errors.push(`${p.id}: illegal FEN`);
        continue;
      }
      let fen = p.fen;
      for (const move of p.solution) {
        if (!oracle.legalMoves(fen).includes(move)) {
          errors.push(`${p.id}: illegal move ${move}`);
          break;
        }
        fen = oracle.playMoves(fen, [move]);
      }
      const mated = oracle.legalMoves(fen).length === 0;
      if (mated !== p.mate) errors.push(`${p.id}: mate is ${p.mate} but the final position ${mated ? 'is' : 'is not'} mate`);
    }
    expect(errors).toEqual([]);
  });

  it('stores the rating and difficulty the rating formula gives', () => {
    const wrong = puzzles.filter((p) => {
      const expected = rate(p.fen, p.solution, p.themes, p.mate);
      return expected.rating !== p.rating || expected.difficulty !== p.difficulty;
    });
    expect(wrong.map((p) => p.id)).toEqual([]);
  });
});
