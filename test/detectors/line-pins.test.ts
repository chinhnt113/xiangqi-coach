import { beforeAll, describe, expect, it } from 'vitest';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { parseFen } from '../../src/board/parse-fen.js';
import { detectLinePins } from '../../src/detectors/line-pins.js';

const START = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

let oracle: RulesOracle;

beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

/** Pins as sorted "pinned<pinner:kind:central" strings, after checking the FEN is legal. */
function pins(fen: string): string[] {
  expect(oracle.isLegalFen(fen), `illegal test FEN ${fen}`).toBe(true);
  return detectLinePins({ fen, board: parseFen(fen), oracle })
    .map((fact) => {
      if (fact.type !== 'pin') throw new Error(`unexpected fact type ${fact.type}`);
      return `${fact.pinned}<${fact.pinner}:${fact.kind}:${fact.centralFile}`;
    })
    .sort();
}

describe('line pins: positive positions', () => {
  it('central cannon pins the black e-soldier against the general through the red soldier screen', () => {
    expect(pins('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR b - - 1 1')).toEqual(['p@e6<C@e2:line:true']);
  });

  it('chariot pin on the central file', () => {
    expect(pins('3k5/9/9/9/4r4/9/9/9/4N4/4K4 w')).toEqual(['N@e1<r@e5:line:true']);
  });

  it('chariot pin off the central file', () => {
    expect(pins('5k3/9/5n3/9/9/9/9/9/5R3/4K4 b')).toEqual(['n@f7<R@f1:line:false']);
  });

  it('chariot pin along a rank', () => {
    expect(pins('3k5/9/9/9/9/9/9/9/9/r1N1K4 w')).toEqual(['N@c0<r@a0:line:false']);
  });

  it('flying general pins the only piece between the generals', () => {
    expect(pins('4k4/9/9/9/9/4C4/9/9/9/4K4 w')).toEqual(['C@e4<k@e9:flyingGeneral:true']);
  });

  it('horse-leg pin: the advisor on e1 blocks the horse on e2 from checking d0', () => {
    const fen = '4k4/9/9/9/9/9/9/4n4/4A4/3K5 w';
    expect(oracle.legalMoves(fen).filter((m) => m.startsWith('e1'))).toEqual([]); // every advisor move is rejected
    expect(pins(fen)).toEqual(['A@e1<n@e2:horseLeg:true']);
  });

  it('horse-leg pin off the central file', () => {
    expect(pins('3k5/9/9/9/9/9/9/9/5Rn2/4K4 w')).toEqual(['R@f1<n@g1:horseLeg:false']);
  });

  it('a cannon pins both of the two pieces between it and the general', () => {
    expect(pins('3k5/9/4c4/9/9/4R4/9/4N4/9/4K4 w')).toEqual(['N@e2<c@e7:line:true', 'R@e4<c@e7:line:true']);
  });

  it('detects a pinned soldier whose only move stays on the pin line (no rejected move to diagnose)', () => {
    expect(pins('3k5/9/4r4/9/9/9/4P4/9/9/4K4 w')).toEqual(['P@e3<r@e7:line:true']);
  });
});

describe('line pins: negative positions', () => {
  it('nothing is pinned in the start position', () => {
    expect(pins(START)).toEqual([]);
  });

  it('two pieces between a chariot and the general: no pin', () => {
    expect(pins('3k5/9/4r4/9/9/4R4/9/4N4/9/4K4 w')).toEqual([]);
  });

  it('the only piece between a cannon and the general is its screen (a check), not pinned', () => {
    expect(pins('3k5/9/4c4/9/9/9/9/4N4/9/4K4 w')).toEqual([]);
  });

  it('a move that would become a cannon screen is illegal but does not make the mover pinned', () => {
    // The horse on c1 may not jump to e2 (it would screen the cannon on e7), yet it blocks nothing now.
    const fen = '3k5/9/4c4/9/9/9/9/9/2N6/4K4 w';
    expect(oracle.legalMoves(fen)).not.toContain('c1e2');
    expect(oracle.legalMoves(fen)).toContain('c1a2');
    expect(pins(fen)).toEqual([]);
  });
});
