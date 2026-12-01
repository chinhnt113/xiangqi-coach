// Pure parts of the puzzle rules: the unique-best-move test, material balance, mechanical themes,
// the rating formula and the record schema. No engine.

import { describe, expect, it } from 'vitest';
import type { EngineLine } from '../../src/engine/uci-engine.js';
import { lineValue, materialBalance, uniqueBestError } from '../../scripts/puzzles/puzzle-line.js';
import { mechanicalThemes, rate } from '../../scripts/puzzles/puzzle-rating.js';
import { puzzleSchemaErrors } from '../../scripts/puzzles/puzzle-types.js';

const line = (move: string, scoreCp: number | null, mate: number | null = null): EngineLine => ({ rank: 1, move, scoreCp, mate, wdl: null, pv: [move] });

describe('uniqueBestError', () => {
  it('accepts a best move that beats the second by 200 cp or more', () => {
    expect(uniqueBestError({ lines: [line('a', 350), line('b', 150)] }, 'a')).toBeNull();
  });

  it('rejects a smaller gap, another engine choice, and an empty result', () => {
    expect(uniqueBestError({ lines: [line('a', 350), line('b', 151)] }, 'a')).toMatch(/only 199 cp/);
    expect(uniqueBestError({ lines: [line('a', 350), line('b', 0)] }, 'b')).toMatch(/prefers a/);
    expect(uniqueBestError({ lines: [] }, 'a')).toMatch(/no line/);
  });

  it('accepts the only mating move and rejects a second mating move', () => {
    expect(uniqueBestError({ lines: [line('a', null, 2), line('b', 900)] }, 'a')).toBeNull();
    expect(uniqueBestError({ lines: [line('a', null, 1), line('b', null, 4)] }, 'a')).toMatch(/also mates/);
  });

  it('accepts the only legal move', () => {
    expect(uniqueBestError({ lines: [line('a', -50)] }, 'a')).toBeNull();
  });

  it('orders mates above any evaluation and shorter mates first', () => {
    expect(lineValue(line('a', null, 1))).toBeGreaterThan(lineValue(line('b', null, 3)));
    expect(lineValue(line('a', null, 3))).toBeGreaterThan(lineValue(line('b', 5000)));
    expect(lineValue(line('a', null, -2))).toBeLessThan(lineValue(line('b', -5000)));
  });
});

describe('materialBalance', () => {
  it('counts from the given side', () => {
    const fen = '4k4/9/9/9/9/9/9/9/9/R3K4 w - - 0 1'; // Red has an extra chariot
    expect(materialBalance(fen, 'red')).toBe(9);
    expect(materialBalance(fen, 'black')).toBe(-9);
  });
});

describe('mechanicalThemes and rate', () => {
  it('tags a double-cannon mate in one as a cannon-screen check', () => {
    const fen = '1nbaka3/9/r8/2p6/4C4/7C1/P7P/9/9/3K5 w - - 0 1';
    expect(mechanicalThemes(fen, ['h4e4'], true)).toEqual(['check', 'mate', 'mateIn1']);
  });

  it('tags a discovered check and a material finish', () => {
    // The horse leaves the e-file, so the chariot on e1 gives check; the horse checks from d7 as well.
    const fen = '2b1k1n2/2r6/9/9/4N4/9/9/9/4R4/3K5 w - - 0 1';
    const themes = mechanicalThemes(fen, ['e5d7', 'e9d9', 'd7c9'], false);
    expect(themes).toContain('discovered-check');
    expect(themes).toContain('material');
    expect(themes).not.toContain('mate');
  });

  it('rates longer lines higher and keeps the rating in 800..2000', () => {
    const fen = '1nbaka3/9/r8/2p6/4C4/7C1/P7P/9/9/3K5 w - - 0 1';
    const one = rate(fen, ['h4e4'], ['check', 'mate'], true);
    const three = rate(fen, ['h4e4', 'a7a8', 'e5e6', 'a8a7', 'e6e7'], ['check', 'mate'], true);
    expect(three.rating).toBeGreaterThan(one.rating);
    for (const r of [one, three]) {
      expect(r.rating).toBeGreaterThanOrEqual(800);
      expect(r.rating).toBeLessThanOrEqual(2000);
      expect(r.difficulty).toBeGreaterThanOrEqual(1);
      expect(r.difficulty).toBeLessThanOrEqual(5);
    }
  });
});

describe('puzzleSchemaErrors', () => {
  const valid = {
    id: 'composed-double-cannon-1',
    fen: '1nbaka3/9/r8/2p6/4C4/7C1/P7P/9/9/3K5 w - - 0 1',
    solution: ['h4e4'],
    themes: ['double-cannon', 'mate'],
    difficulty: 1,
    rating: 900,
    source: { kind: 'composed', pattern: 'double-cannon', url: 'https://zh.wikipedia.org/wiki/%E9%87%8D%E7%82%AE' },
    mate: true,
  };

  it('accepts a valid record', () => {
    expect(puzzleSchemaErrors(valid, 0)).toEqual([]);
  });

  it('reports each broken field', () => {
    const errors = puzzleSchemaErrors(
      { ...valid, id: 'Bad Id', solution: ['h4e4', 'a7a8'], themes: ['nonsense'], difficulty: 6, rating: 50, mate: 'yes', source: { kind: 'online' } },
      0,
    );
    expect(errors.join('\n')).toMatch(/id must/);
    expect(errors.join('\n')).toMatch(/odd number/);
    expect(errors.join('\n')).toMatch(/unknown theme/);
    expect(errors.join('\n')).toMatch(/difficulty/);
    expect(errors.join('\n')).toMatch(/rating/);
    expect(errors.join('\n')).toMatch(/mate must/);
    expect(errors.join('\n')).toMatch(/online puzzles need/);
  });

  it('requires the pattern to appear in the themes', () => {
    expect(puzzleSchemaErrors({ ...valid, themes: ['mate'] }, 0)).toEqual(['composed-double-cannon-1: themes must include source.pattern']);
  });
});
