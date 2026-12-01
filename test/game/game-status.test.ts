import { describe, expect, it } from 'vitest';
import { parseFen } from '../../src/board/parse-fen.js';
import { evaluateStatus, positionKey, type PlyFacts } from '../../src/game/game-status.js';

const current = parseFen('3k5/9/9/9/9/9/9/9/9/R3K4 w - - 10 20');

/** Keys A B A B A: position A occurs for the third time after four plies. */
const keys = ['A', 'B', 'A', 'B', 'A'];
const plies = (redChecks: boolean, blackChecks: boolean): PlyFacts[] =>
  [0, 1, 2, 3].map((i) => (i % 2 === 0 ? { side: 'red', givesCheck: redChecks } : { side: 'black', givesCheck: blackChecks }));
const status = (facts: PlyFacts[]) =>
  evaluateStatus({ current, positionKeys: keys, plies: facts, legalMoveCount: 5, inCheck: false, resignedBy: null });

describe('evaluateStatus repetition', () => {
  it('draws when neither or both sides checked on every move of the cycle', () => {
    expect(status(plies(false, false))).toEqual({ result: 'draw', reason: 'repetition' });
    expect(status(plies(true, true))).toEqual({ result: 'draw', reason: 'repetition' });
  });

  it('makes the one perpetual checker lose', () => {
    expect(status(plies(false, true))).toEqual({ result: 'red_wins', reason: 'perpetual_check' });
  });

  it('rejects a key list that does not match the plies', () => {
    expect(() =>
      evaluateStatus({ current, positionKeys: ['A'], plies: plies(false, false), legalMoveCount: 5, inCheck: false, resignedBy: null }),
    ).toThrow(/one position key per ply/);
  });
});

describe('positionKey', () => {
  it('ignores the move counters', () => {
    expect(positionKey('3k5/9/9/9/9/9/9/9/9/R3K4 w - - 10 20')).toBe(positionKey('3k5/9/9/9/9/9/9/9/9/R3K4 w - - 0 1'));
    expect(positionKey('3k5/9/9/9/9/9/9/9/9/R3K4 w')).not.toBe(positionKey('3k5/9/9/9/9/9/9/9/9/R3K4 b'));
  });
});
