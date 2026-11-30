// Hanging piece detector on hand-built positions with known answers. Every FEN is first checked
// against the ffish rules oracle so a typo cannot silently turn into a different position.

import { beforeAll, describe, expect, it } from 'vitest';
import type { Side } from '../../src/board/board-types.js';
import { parseFen } from '../../src/board/parse-fen.js';
import { createRulesOracle, type RulesOracle } from '../../src/board/rules-oracle.js';
import { loadFfishNode } from '../../src/board/load-ffish-node.js';
import { detectHangingPieces } from '../../src/detectors/hanging-pieces.js';
import type { DetectedFact, HangingPieceFact } from '../../src/fact-sheet/fact-types.js';

const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w';

let oracle: RulesOracle;

beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

function detect(fen: string): DetectedFact[] {
  expect(oracle.isLegalFen(fen), `illegal test FEN ${fen}`).toBe(true);
  const facts = detectHangingPieces({ fen, board: parseFen(fen), oracle });
  return [...facts].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

function hanging(
  piece: string,
  side: Side,
  attackers: string[],
  defenders: string[],
  valueAtStake: number,
): Omit<HangingPieceFact, 'id'> {
  return { type: 'hangingPiece', piece, side, attackers, defenders, valueAtStake, engine: { status: 'unchecked', reason: 'pending' } };
}

describe('detectHangingPieces: reported', () => {
  it('an undefended chariot attacked by a horse, attacker to move', () => {
    expect(detect('5k3/9/9/9/3r5/9/2N6/9/9/4K4 w')).toEqual([hanging('r@d5', 'black', ['N@c3'], [], 9)]);
  });

  it('the same chariot when its own side is to move (judged by flipping the side to move)', () => {
    expect(detect('5k3/9/9/9/3r5/9/2N6/9/9/4K4 b')).toEqual([hanging('r@d5', 'black', ['N@c3'], [], 9)]);
  });

  it('a defended cannon attacked by a cheaper soldier', () => {
    expect(detect('5k3/9/9/r3c4/4P4/9/9/9/9/3K5 w')).toEqual([hanging('c@e6', 'black', ['P@e5'], ['r@a6'], 4.5)]);
  });

  it('lists only attackers whose capture is legal: the pinned horse e2 is left out', () => {
    // Red horse e2 is pinned to the general e0 by the chariot e8; the chariot c0 can still take c3.
    expect(detect('5k3/4r4/9/9/9/9/2c6/4N4/9/2R1K1B2 w')).toEqual([hanging('c@c3', 'black', ['R@c0'], [], 4.5)]);
  });

  it('drops a defender whose recapture is illegal: the black horse e7 is pinned by the chariot e1', () => {
    // Both chariots on rank 5 hang. The horse e7 attacks d5 but may not leave the e-file.
    // The horse itself is attacked by the chariot e1 but defended by the elephant c9, so it is not reported.
    expect(detect('2b1k4/9/4n4/9/R2r5/9/9/9/4R4/5K3 w')).toEqual([
      hanging('R@a5', 'red', ['r@d5'], [], 9),
      hanging('r@d5', 'black', ['R@a5'], [], 9),
    ]);
  });

  it("the undefended black centre soldier after the central cannon h2e2", () => {
    expect(detect('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR b')).toEqual([
      hanging('p@e6', 'black', ['C@e2'], [], 1),
    ]);
  });
});

describe('detectHangingPieces: not reported', () => {
  it('the start position has no hanging pieces', () => {
    expect(detect(START_FEN)).toEqual([]);
  });

  it('a piece attacked only by a pinned piece, whose capture is illegal', () => {
    // Black cannon c3 is attacked only by the red horse e2, pinned to the general e0 by the chariot e8.
    // The horse itself is attacked by the chariot but defended by the elephant g0.
    expect(detect('5k3/4r4/9/9/9/9/2c6/4N4/9/4K1B2 w')).toEqual([]);
  });

  it('a defended piece attacked by a more valuable piece', () => {
    // Red chariot a6 attacks the black cannon e6, which the horse d8 defends.
    expect(detect('5k3/3n5/9/R3c4/9/9/9/9/9/4K4 w')).toEqual([]);
  });

  it('a defended piece attacked by an equally valuable piece', () => {
    // The horses c3 and d5 attack each other; the chariots a3 and d9 defend them.
    expect(detect('3rk4/9/9/9/3n5/9/R1N6/9/9/5K3 w')).toEqual([]);
  });

  it('skips the side not to move when flipping would leave the side to move in check', () => {
    // Red is in check from the chariot e7, so "black to move" is illegal and the chariot a7 is not hanging.
    // Red's own capture of the checking chariot is legal, so that chariot is reported.
    expect(detect('5k3/9/R3r4/9/9/9/9/9/9/4K4 w')).toEqual([hanging('r@e7', 'black', ['R@a7'], [], 9)]);
  });
});
