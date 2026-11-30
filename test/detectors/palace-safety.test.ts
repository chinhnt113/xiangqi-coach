import { beforeAll, describe, expect, it } from 'vitest';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { parseFen } from '../../src/board/parse-fen.js';
import type { Side } from '../../src/board/board-types.js';
import { detectPalaceSafety } from '../../src/detectors/palace-safety.js';
import type { PalaceSafetyFact } from '../../src/fact-sheet/fact-types.js';

const START = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

let oracle: RulesOracle;

beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

function palace(fen: string, side: Side): Omit<PalaceSafetyFact, 'id'> {
  expect(oracle.isLegalFen(fen), `illegal test FEN ${fen}`).toBe(true);
  const facts = detectPalaceSafety({ fen, board: parseFen(fen), oracle });
  expect(facts.map((f) => (f.type === 'palaceSafety' ? f.side : f.type))).toEqual(['red', 'black']);
  const fact = facts.find((f) => f.type === 'palaceSafety' && f.side === side);
  if (fact?.type !== 'palaceSafety') throw new Error(`no palace fact for ${side}`);
  return fact;
}

/** "square:attackers/defenders" for the named points. */
function counts(fact: Omit<PalaceSafetyFact, 'id'>, squares: string[]): string[] {
  return squares.map((sq) => {
    const point = fact.points.find((p) => p.square === sq);
    return `${sq}:${point?.attackers}/${point?.defenders}`;
  });
}

describe('palace safety: positive positions', () => {
  it('start position: full guard, exact counts, nothing weak', () => {
    const red = palace(START, 'red');
    expect(red).toMatchObject({ general: 'K@e0', advisors: 2, elephants: 2, inCheck: false, weakPoints: [], attackersNearPalace: [] });
    expect(red.points.map((p) => p.square)).toEqual(['d0', 'd1', 'd2', 'e0', 'e1', 'e2', 'f0', 'f1', 'f2']);
    // e1: general and both advisors; e2: both elephants; d0: the general only (the advisor on d0 does not count).
    expect(counts(red, ['d0', 'e0', 'e1', 'e2', 'd2'])).toEqual(['d0:0/1', 'e0:0/0', 'e1:0/3', 'e2:0/2', 'd2:0/0']);
    const black = palace(START, 'black');
    expect(black).toMatchObject({ general: 'k@e9', advisors: 2, elephants: 2, inCheck: false, weakPoints: [], attackersNearPalace: [] });
    expect(counts(black, ['d9', 'e9', 'e8', 'e7'])).toEqual(['d9:0/1', 'e9:0/0', 'e8:0/3', 'e7:0/2']);
  });

  it('a checking chariot on the open central file leaves e7 and e9 weak', () => {
    const black = palace('4k4/9/9/9/4R4/9/9/9/9/3K5 b', 'black');
    expect(black).toMatchObject({ general: 'k@e9', advisors: 0, elephants: 0, inCheck: true });
    expect(black.weakPoints).toEqual(['e7', 'e9']);
    expect(black.attackersNearPalace).toEqual(['R@e5']);
    expect(counts(black, ['e7', 'e8', 'e9', 'd9'])).toEqual(['e7:1/0', 'e8:1/1', 'e9:1/0', 'd9:0/1']);
  });

  it('a chariot on the rib file plus a horse overload f0 without giving check', () => {
    const red = palace('3k1r3/9/9/9/9/9/9/6n2/9/4K4 w', 'red');
    expect(red.inCheck).toBe(false);
    expect(red.weakPoints).toEqual(['f0', 'f1', 'f2']);
    expect(red.attackersNearPalace).toEqual(['n@g2', 'r@f9']);
    expect(counts(red, ['e1', 'f0', 'f1', 'f2'])).toEqual(['e1:1/1', 'f0:2/1', 'f1:1/0', 'f2:1/0']);
  });

  it('a cannon checking over the e6 soldier: only the general square is weak, the elephants hold e7', () => {
    const black = palace('rnbakabnr/9/1c5c1/p1p1p1p1p/4C4/9/P1P1P1P1P/1C7/9/RNBAKABNR b - - 1 2', 'black');
    expect(black).toMatchObject({ inCheck: true, advisors: 2, elephants: 2, weakPoints: ['e9'], attackersNearPalace: ['C@e5'] });
    expect(counts(black, ['e7', 'e8', 'e9'])).toEqual(['e7:1/2', 'e8:1/3', 'e9:1/0']);
  });
});

describe('palace safety: negative positions', () => {
  it('bare generals: no attackers, no weak points, no check', () => {
    for (const side of ['red', 'black'] as const) {
      const fact = palace('3k5/9/9/9/9/9/9/9/9/4K4 w', side);
      expect(fact).toMatchObject({ advisors: 0, elephants: 0, inCheck: false, weakPoints: [], attackersNearPalace: [] });
      expect(fact.points.every((p) => p.attackers === 0)).toBe(true);
    }
  });

  it('own chariot behind the general defends but does not count as an attacker', () => {
    const red = palace('1r1k5/9/9/9/9/9/9/9/9/1R2K4 w', 'red');
    expect(red).toMatchObject({ inCheck: false, weakPoints: [], attackersNearPalace: [] });
    expect(counts(red, ['d0', 'e0'])).toEqual(['d0:0/2', 'e0:0/1']);
  });
});
