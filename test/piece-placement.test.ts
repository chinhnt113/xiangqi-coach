// Placement checks that keep impossible positions away from Pikafish, which exits on them.
import { beforeAll, describe, expect, it } from 'vitest';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { parseFen } from '../src/board/parse-fen.js';
import { placementErrors } from '../src/board/piece-placement.js';
import { createRulesOracle, type RulesOracle } from '../src/board/rules-oracle.js';

const START = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w';

let oracle: RulesOracle;
beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

describe('placementErrors', () => {
  it('accepts the start position and a middlegame', () => {
    expect(placementErrors(parseFen(START))).toEqual([]);
    expect(placementErrors(parseFen('r1bakab1r/9/1cn3nc1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R b'))).toEqual([]);
  });

  it('rejects an elephant off its squares', () => {
    expect(placementErrors(parseFen('4k4/2b6/9/9/9/9/9/9/9/4K4 w'))).toEqual(['black elephant cannot stand on c8']);
  });

  it('rejects an advisor off the palace diagonals and a general outside the palace', () => {
    expect(placementErrors(parseFen('3k5/9/9/9/9/9/9/9/4A4/2K6 w'))).toEqual(['red general cannot stand on c0']);
    expect(placementErrors(parseFen('3k5/9/9/9/9/9/9/9/3A5/4K4 w'))).toEqual(['red advisor cannot stand on d1']);
  });

  it('rejects soldiers behind their start rank or on a file they cannot reach before the river', () => {
    expect(placementErrors(parseFen('3k5/9/9/9/9/9/1P7/9/9/4K4 w'))).toEqual(['red soldier cannot stand on b3']);
    expect(placementErrors(parseFen('3k5/9/9/9/9/9/9/9/P8/4K4 w'))).toEqual(['red soldier cannot stand on a1']);
    expect(placementErrors(parseFen('3k5/9/9/9/1P7/9/9/9/9/4K4 w'))).toEqual([]); // crossed the river: any file
  });

  it('rejects more pieces of a kind than a side starts with', () => {
    expect(placementErrors(parseFen('3k5/9/9/9/9/9/9/9/9/RRR1K4 w'))).toEqual(['too many pieces: 3 x red chariot']);
  });
});

describe('isLegalFen with placement checks', () => {
  it('rejects a FEN ffish alone would accept', () => {
    expect(oracle.isLegalFen('4k4/2b6/9/9/9/9/9/9/9/4K4 w')).toBe(false);
    expect(oracle.isLegalFen(START)).toBe(true);
  });

  it('rejects FENs that Pikafish refuses: side not to move in check, facing generals, counters out of range', () => {
    expect(oracle.isLegalFen('3k5/9/9/9/4r4/9/9/9/9/4K4 b - - 0 1')).toBe(false);
    expect(oracle.isLegalFen('4k4/9/9/9/9/9/9/9/9/4K4 b')).toBe(false);
    expect(oracle.isLegalFen(`${START} - - 120 1`)).toBe(false);
    expect(oracle.isLegalFen(`${START} - - 0 100001`)).toBe(false);
    expect(oracle.isLegalFen(`${START} - - 119 100000`)).toBe(true);
  });
});
