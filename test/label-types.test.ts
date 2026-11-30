import { beforeAll, describe, expect, it } from 'vitest';
import { createRulesOracle, type RulesOracle } from '../src/board/rules-oracle.js';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { validateLabeledPositions } from '../src/evaluation/label-types.js';

// Red cannon e2, Red general e0, Black general e9, Black elephant e7, Black horse e5.
const FEN = '4k4/9/4b4/9/4n4/9/9/4C4/9/4K4 b - - 0 1';

let oracle: RulesOracle;
beforeAll(async () => {
  oracle = createRulesOracle(await loadFfishNode());
});

const entry = (over: Record<string, unknown> = {}, labels: Record<string, unknown> = {}) => ({
  id: 'p1',
  fen: FEN,
  source: 'composed',
  labels: {
    hanging: [],
    cannonThreats: [],
    pins: [],
    openFiles: { open: [], semiOpenForRed: [], semiOpenForBlack: [] },
    palaceWeakPoints: { red: [], black: [] },
    ...labels,
  },
  notes: '',
  ...over,
});

describe('validateLabeledPositions', () => {
  it('accepts a correct entry with piece refs', () => {
    const e = entry({}, {
      hanging: ['n@e5'],
      cannonThreats: [{ attacker: 'C@e2', target: 'n@e5', kind: 'direct' }],
      pins: [{ pinned: 'b@e7', pinner: 'C@e2', kind: 'line' }],
      openFiles: { open: ['a'], semiOpenForRed: ['e'], semiOpenForBlack: [] },
      palaceWeakPoints: { red: [], black: ['d9'] },
    });
    expect(validateLabeledPositions([e], oracle)).toEqual({ ok: true, errors: [] });
  });

  it('rejects a ref to the wrong piece, wrong case, or empty square', () => {
    for (const ref of ['N@e5', 'n@e4', 'R@e2']) {
      const r = validateLabeledPositions([entry({}, { hanging: [ref] })], oracle);
      expect(r.ok, ref).toBe(false);
      expect(r.errors[0]).toContain('p1');
    }
  });

  it('rejects an illegal FEN', () => {
    const r = validateLabeledPositions([entry({ fen: 'not a fen' })], oracle);
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toContain('illegal FEN');
  });

  it('rejects unknown kinds, sources, files and squares', () => {
    const r = validateLabeledPositions([
      entry({ source: 'guess' }, {
        cannonThreats: [{ attacker: 'C@e2', target: 'n@e5', kind: 'maybe' }],
        pins: [{ pinned: 'b@e7', pinner: 'C@e2', kind: 'diagonal' }],
        openFiles: { open: ['z'], semiOpenForRed: [], semiOpenForBlack: [] },
        palaceWeakPoints: { red: ['x9'], black: [] },
      }),
    ], oracle);
    expect(r.errors).toHaveLength(5);
  });

  it('rejects duplicate ids and a non-array root', () => {
    expect(validateLabeledPositions([entry(), entry()], oracle).errors.join()).toContain('duplicate id');
    expect(validateLabeledPositions({}, oracle).ok).toBe(false);
  });
});
