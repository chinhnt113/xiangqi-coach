// compareFacts on hand-made fact sheets: set matching for tactical detectors, refuted threats
// excluded, field agreement for open files and palace points, and label consistency checks.

import { describe, expect, it } from 'vitest';
import { compareFacts, labelConsistencyErrors } from '../src/evaluation/compare-facts.js';
import type { LabeledPosition, PositionLabels } from '../src/evaluation/label-types.js';
import type { EngineVerdict, Fact, FactSheet } from '../src/fact-sheet/fact-types.js';

const FEN = '4k4/9/4b4/9/4n4/9/9/4C4/9/4K4 b - - 0 1';
const CONFIRMED: EngineVerdict = { status: 'confirmed', line: ['e2e5'], lossCp: 0 };
const REFUTED: EngineVerdict = { status: 'refuted', line: ['e5c4'], lossCp: 300 };
const UNCHECKED: EngineVerdict = { status: 'unchecked', reason: 'latent' };

const sheet = (facts: Fact[]): FactSheet => ({ fen: FEN, sideToMove: 'black', engine: null, material: { red: 4.5, black: 6 }, facts });

const position = (labels: Partial<PositionLabels> = {}): LabeledPosition => ({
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
});

const hanging = (id: string, piece: string, engine: EngineVerdict): Fact => ({
  id, type: 'hangingPiece', piece, side: 'black', attackers: [], defenders: [], valueAtStake: 4, engine,
});
const cannon = (id: string, target: string, kind: 'direct' | 'latent', engine: EngineVerdict): Fact => ({
  id, type: 'cannonThreat', kind, attacker: 'C@e2', target, screen: 'n@e5', screenOwner: 'enemy', targetsGeneral: false, engine,
});

describe('compareFacts: tactical detectors', () => {
  it('splits hanging pieces into TP, FP and FN; unchecked counts as a claim', () => {
    const c = compareFacts(sheet([hanging('f1', 'n@e5', UNCHECKED), hanging('f2', 'b@e7', CONFIRMED)]), position({ hanging: ['n@e5', 'C@e2'] }));
    expect(c.hanging).toEqual({ truePositives: ['n@e5'], falsePositives: ['b@e7'], falseNegatives: ['C@e2'] });
    expect(c.confirmedFalsePositives).toEqual(['b@e7']);
  });

  it('ignores refuted threats, so a refuted fact on an unlabeled piece is not a false positive', () => {
    const c = compareFacts(sheet([hanging('f1', 'n@e5', REFUTED), cannon('f2', 'b@e7', 'direct', REFUTED)]), position());
    expect(c.hanging).toEqual({ truePositives: [], falsePositives: [], falseNegatives: [] });
    expect(c.cannonThreats.falsePositives).toEqual([]);
    expect(c.confirmedFalsePositives).toEqual([]);
  });

  it('a refuted fact on a labeled piece is a false negative', () => {
    const c = compareFacts(sheet([hanging('f1', 'n@e5', REFUTED)]), position({ hanging: ['n@e5'] }));
    expect(c.hanging.falseNegatives).toEqual(['n@e5']);
  });

  it('matches cannon threats by attacker, target and kind, counting duplicates once', () => {
    const facts = [cannon('f1', 'b@e7', 'latent', UNCHECKED), cannon('f2', 'b@e7', 'latent', UNCHECKED), cannon('f3', 'k@e9', 'direct', CONFIRMED)];
    const labels = { cannonThreats: [{ attacker: 'C@e2', target: 'b@e7', kind: 'latent' as const }, { attacker: 'C@e2', target: 'k@e9', kind: 'latent' as const }] };
    const c = compareFacts(sheet(facts), position(labels));
    expect(c.cannonThreats.truePositives).toEqual(['C@e2 -> b@e7 (latent)']);
    expect(c.cannonThreats.falsePositives).toEqual(['C@e2 -> k@e9 (direct)']);
    expect(c.cannonThreats.falseNegatives).toEqual(['C@e2 -> k@e9 (latent)']);
    expect(c.confirmedFalsePositives).toEqual(['C@e2 -> k@e9 (direct)']);
  });

  it('matches pins by pinned piece, pinner and kind', () => {
    const pin: Fact = { id: 'f1', type: 'pin', kind: 'line', pinned: 'n@e5', pinner: 'C@e2', centralFile: true };
    const c = compareFacts(sheet([pin]), position({ pins: [{ pinned: 'n@e5', pinner: 'C@e2', kind: 'horseLeg' }] }));
    expect(c.pins.falsePositives).toEqual(['n@e5 pinned by C@e2 (line)']);
    expect(c.pins.falseNegatives).toEqual(['n@e5 pinned by C@e2 (horseLeg)']);
  });
});

describe('compareFacts: field detectors', () => {
  it('scores open files over all 9 files, a file without a fact being closed', () => {
    const facts: Fact[] = [
      { id: 'f1', type: 'openFile', file: 'a', status: 'open', chariots: [], tags: [] },
      { id: 'f2', type: 'openFile', file: 'e', status: 'semiOpenForRed', chariots: [], tags: ['central'] },
    ];
    const c = compareFacts(sheet(facts), position({ openFiles: { open: ['a', 'b'], semiOpenForRed: [], semiOpenForBlack: ['e'] } }));
    expect(c.openFiles.total).toBe(9);
    expect(c.openFiles.agreed).toBe(7);
    expect(c.openFiles.disagreements).toEqual([
      { field: 'b', predicted: 'closed', labeled: 'open' },
      { field: 'e', predicted: 'semiOpenForRed', labeled: 'semiOpenForBlack' },
    ]);
  });

  it('scores palace weak points over the 18 palace points of both sides', () => {
    const palace: Fact = {
      id: 'f1', type: 'palaceSafety', side: 'black', general: 'k@e9', advisors: 0, elephants: 1, inCheck: false,
      points: [], weakPoints: ['d9', 'e8'], attackersNearPalace: [],
    };
    const c = compareFacts(sheet([palace]), position({ palaceWeakPoints: { red: ['e1'], black: ['d9'] } }));
    expect(c.palaceWeakPoints.total).toBe(18);
    expect(c.palaceWeakPoints.agreed).toBe(16);
    expect(c.palaceWeakPoints.disagreements).toEqual([
      { field: 'e1', predicted: 'not weak', labeled: 'weak' },
      { field: 'e8', predicted: 'weak', labeled: 'not weak' },
    ]);
  });
});

describe('labelConsistencyErrors', () => {
  it('accepts consistent labels', () => {
    expect(labelConsistencyErrors(position({ openFiles: { open: ['a'], semiOpenForRed: ['e'], semiOpenForBlack: [] } }))).toEqual([]);
  });

  it('flags a palace point outside the side palace and a file under two statuses', () => {
    const errors = labelConsistencyErrors(position({
      openFiles: { open: ['a'], semiOpenForRed: ['a'], semiOpenForBlack: [] },
      palaceWeakPoints: { red: ['d9'], black: [] },
    }));
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('not in red');
    expect(errors[1]).toContain('file a');
  });
});
