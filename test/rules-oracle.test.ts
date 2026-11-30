import { beforeAll, describe, expect, it } from 'vitest';
import { createRulesOracle, ffishMoveToUci, mulberry32, uciMoveToFfish, type RulesOracle } from '../src/board/rules-oracle.js';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { parseFen } from '../src/board/parse-fen.js';
import { legalMoves } from '../src/board/legal-moves.js';
import { moveToUci } from '../src/board/board-types.js';

const START = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

let oracle: RulesOracle;

beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

describe('notation conversion', () => {
  it('shifts ranks between ffish (1..10) and Pikafish (0..9)', () => {
    expect(ffishMoveToUci('h3e3')).toBe('h2e2');
    expect(ffishMoveToUci('b10b1')).toBe('b9b0');
    expect(uciMoveToFfish('h2e2')).toBe('h3e3');
    expect(uciMoveToFfish('b9b0')).toBe('b10b1');
  });

  it('rejects moves in the wrong notation', () => {
    expect(() => ffishMoveToUci('h0e0')).toThrow();
    expect(() => uciMoveToFfish('b10b1')).toThrow();
    expect(() => uciMoveToFfish('z2e2')).toThrow();
  });
});

describe('rules oracle', () => {
  it('loads ffish once per process', async () => {
    expect(await loadFfishNode()).toBe(await loadFfishNode());
  });

  it('lists the 44 start-position moves in Pikafish notation', () => {
    const moves = oracle.legalMoves(START);
    expect(moves).toHaveLength(44);
    expect(moves).toContain('h2e2');
    expect(moves).toContain('b0c2');
    expect(moves.every((m) => /^[a-i][0-9][a-i][0-9]$/.test(m))).toBe(true);
  });

  it('accepts valid FENs and rejects malformed ones', () => {
    expect(oracle.isLegalFen(START)).toBe(true);
    expect(oracle.isLegalFen('4k4/9/9/9/9/9/9/9/4R4/3K5 b - - 0 20')).toBe(true);
    expect(oracle.isLegalFen('not a fen')).toBe(false);
    expect(oracle.isLegalFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5Q1/9/RNBAKABNR w - - 0 1')).toBe(false);
    expect(() => oracle.legalMoves('not a fen')).toThrow(/Invalid xiangqi FEN/);
  });

  it('plays moves given in Pikafish notation', () => {
    expect(oracle.playMoves(START, ['h2e2', 'h9g7'])).toBe(
      'rnbakab1r/9/1c4nc1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w - - 2 2',
    );
    expect(oracle.playMoves(START, [])).toBe(START);
  });

  it('throws on an illegal move', () => {
    expect(() => oracle.playMoves(START, ['a0a5'])).toThrow(/Illegal move "a0a5"/);
  });

  it('agrees with our generator on the hand-checked rule positions', () => {
    // Horse leg blocked, elephant moves, generals that must not face each other.
    for (const fen of [
      '3k5/9/9/9/9/9/9/9/1P7/1N2K4 w - - 0 1',
      '3k5/9/9/9/9/9/9/9/9/2B1K4 w - - 0 1',
      '4k4/9/9/9/9/9/9/9/9/3K5 w - - 0 1',
    ]) {
      expect(legalMoves(parseFen(fen)).map(moveToUci).sort()).toEqual(oracle.legalMoves(fen).sort());
    }
  });
});

describe('randomPlayout', () => {
  it('is deterministic for a seed and starts from the start position', () => {
    const first = oracle.randomPlayout(7, 40);
    expect(first).toEqual(oracle.randomPlayout(7, 40));
    expect(first[0]).toBe(START);
    expect(first.length).toBeLessThanOrEqual(41);
    expect(first.length).toBeGreaterThan(1);
    expect(oracle.randomPlayout(8, 40)).not.toEqual(first);
  });

  it('returns only the start position for zero plies', () => {
    expect(oracle.randomPlayout(1, 0)).toEqual([START]);
  });

  it('rejects bad arguments', () => {
    expect(() => oracle.randomPlayout(1.5, 10)).toThrow(RangeError);
    expect(() => oracle.randomPlayout(1, -1)).toThrow(RangeError);
  });

  it('every playout position is a valid FEN', () => {
    for (const fen of oracle.randomPlayout(42, 60)) expect(oracle.isLegalFen(fen)).toBe(true);
  });
});

describe('mulberry32', () => {
  it('repeats for the same seed and stays in [0, 1)', () => {
    const a = mulberry32(123);
    const b = mulberry32(123);
    for (let i = 0; i < 100; i++) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});
