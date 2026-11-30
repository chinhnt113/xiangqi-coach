import { describe, expect, it } from 'vitest';
import { parseSquareName, squareName } from '../src/board/board-types.js';
import { parseFen, toFen } from '../src/board/parse-fen.js';

const ROUND_TRIP_FENS = {
  start: 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
  midgame: 'r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R b - - 0 1',
  endgame: '3k5/4a4/9/9/9/9/9/9/4A4/3RK4 w - - 12 60',
  crossedSoldiers: '4k4/9/3P1P3/4p4/9/9/2p6/9/9/4K4 b - - 3 40',
  inCheck: '4k4/9/9/9/9/9/9/9/4R4/3K5 b - - 0 20',
};

describe('parseFen / toFen', () => {
  it.each(Object.entries(ROUND_TRIP_FENS))('round-trips the %s position', (_name, fen) => {
    expect(toFen(parseFen(fen))).toBe(fen);
  });

  it('reads pieces at the right squares and side to move', () => {
    const board = parseFen(ROUND_TRIP_FENS.start);
    expect(board.sideToMove).toBe('red');
    expect(board.cells[parseSquareName('e0')]).toEqual({ side: 'red', kind: 'general' });
    expect(board.cells[parseSquareName('b2')]).toEqual({ side: 'red', kind: 'cannon' });
    expect(board.cells[parseSquareName('h9')]).toEqual({ side: 'black', kind: 'horse' });
    expect(board.cells[parseSquareName('c6')]).toEqual({ side: 'black', kind: 'soldier' });
    expect(board.cells[parseSquareName('e4')]).toBeNull();
  });

  it('fills defaults for a two-field FEN', () => {
    const fen = 'r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R b';
    expect(toFen(parseFen(fen))).toBe(ROUND_TRIP_FENS.midgame);
  });

  it('accepts H and E aliases and writes canonical letters', () => {
    const aliased = 'rheakaehr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RHEAKAEHR w - - 0 1';
    expect(toFen(parseFen(aliased))).toBe(ROUND_TRIP_FENS.start);
  });

  it.each([
    ['nine ranks', 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/RNBAKABNR w'],
    ['a short rank', 'rnbakabnr/8/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w'],
    ['a long rank', 'rnbakabnr/9/1c5c2/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w'],
    ['an unknown letter', 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5Q1/9/RNBAKABNR w'],
    ['a missing side to move', 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR'],
    ['a bad side to move', 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR x'],
    ['a missing general', 'rnba1abnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w'],
    ['a bad move counter', 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - x 1'],
  ])('rejects a FEN with %s', (_reason, fen) => {
    expect(() => parseFen(fen)).toThrow(/Invalid FEN/);
  });
});

describe('square names', () => {
  it('maps a0, i0, e4 and i9 to their indices and back', () => {
    for (const [name, index] of [['a0', 0], ['i0', 8], ['e4', 40], ['i9', 89]] as const) {
      expect(parseSquareName(name)).toBe(index);
      expect(squareName(index)).toBe(name);
    }
  });

  it('rejects ffish-style rank 10 and out-of-range indices', () => {
    expect(() => parseSquareName('a10')).toThrow();
    expect(() => squareName(90)).toThrow(RangeError);
  });
});
