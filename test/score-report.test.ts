// scoreComparisons and the text formatters: precision and recall sums, zero denominators, targets.

import { describe, expect, it } from 'vitest';
import type { FieldMatch, PositionComparison, TacticalMatch } from '../src/evaluation/compare-facts.js';
import { formatMisses, formatScoreTable, formatSweepLine, scoreComparisons } from '../src/evaluation/score-report.js';

const keys = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const tactical = (tp: number, fp: number, fn: number): TacticalMatch => ({
  truePositives: keys('tp', tp), falsePositives: keys('fp', fp), falseNegatives: keys('fn', fn),
});
const field = (total: number, wrong: number): FieldMatch => ({
  total,
  agreed: total - wrong,
  disagreements: keys('x', wrong).map((f) => ({ field: f, predicted: 'open', labeled: 'closed' })),
});

const comparison = (over: Partial<PositionComparison> = {}): PositionComparison => ({
  id: 'p1',
  fen: '4k4/9/9/9/9/9/9/9/9/4K4 w',
  hanging: tactical(0, 0, 0),
  cannonThreats: tactical(0, 0, 0),
  pins: tactical(0, 0, 0),
  openFiles: field(9, 0),
  palaceWeakPoints: field(18, 0),
  confirmedFalsePositives: [],
  ...over,
});

describe('scoreComparisons', () => {
  it('sums counts across positions and passes when every target is met', () => {
    const report = scoreComparisons([
      comparison({ hanging: tactical(5, 0, 1) }),
      comparison({ hanging: tactical(4, 1, 1), openFiles: field(9, 1) }),
    ]);
    expect(report.positions).toBe(2);
    expect(report.tactical.hanging).toMatchObject({ truePositives: 9, falsePositives: 1, falseNegatives: 2, precision: 0.9, pass: true });
    expect(report.tactical.hanging.recall).toBeCloseTo(9 / 11);
    expect(report.field.openFiles).toMatchObject({ agreed: 17, total: 18, pass: true });
    expect(report.pass).toBe(true);
  });

  it('fails a detector below the precision or recall target', () => {
    expect(scoreComparisons([comparison({ pins: tactical(8, 2, 0) })]).tactical.pins.pass).toBe(false); // precision 80%
    expect(scoreComparisons([comparison({ pins: tactical(7, 0, 3) })]).tactical.pins.pass).toBe(false); // recall 70%
    expect(scoreComparisons([comparison({ pins: tactical(7, 0, 3) })]).pass).toBe(false);
  });

  it('fails field agreement below 90%', () => {
    const report = scoreComparisons([comparison({ palaceWeakPoints: field(18, 2) })]);
    expect(report.field.palaceWeakPoints.agreement).toBeCloseTo(16 / 18);
    expect(report.field.palaceWeakPoints.pass).toBe(false);
  });

  it('reports n/a for zero denominators, passing only when no labels of that kind exist', () => {
    const none = scoreComparisons([comparison()]);
    expect(none.tactical.cannonThreats).toMatchObject({ precision: null, recall: null, pass: true });
    expect(none.pass).toBe(true);

    const missedAll = scoreComparisons([comparison({ cannonThreats: tactical(0, 0, 3) })]);
    expect(missedAll.tactical.cannonThreats).toMatchObject({ precision: null, recall: 0, pass: false });

    const onlyFalseAlarms = scoreComparisons([comparison({ cannonThreats: tactical(0, 2, 0) })]);
    expect(onlyFalseAlarms.tactical.cannonThreats).toMatchObject({ precision: 0, recall: null, pass: false });

    expect(scoreComparisons([])).toMatchObject({ positions: 0, pass: true, field: { openFiles: { agreement: null, pass: true } } });
  });

  it('fails on any confirmed false positive', () => {
    const report = scoreComparisons([comparison({ hanging: tactical(20, 1, 0), confirmedFalsePositives: ['fp0'] })]);
    expect(report.tactical.hanging.pass).toBe(true);
    expect(report.confirmedFalsePositives).toBe(1);
    expect(report.pass).toBe(false);
  });
});

describe('formatters', () => {
  it('prints the table with n/a, percentages and the overall verdict', () => {
    const text = formatScoreTable(scoreComparisons([comparison({ hanging: tactical(9, 1, 0), openFiles: field(9, 1) })]));
    expect(text).toMatch(/^hanging\s+9\s+1\s+0\s+90\.0%\s+100\.0%\s+PASS$/m);
    expect(text).toMatch(/^pins\s+0\s+0\s+0\s+n\/a\s+n\/a\s+PASS$/m);
    expect(text).toMatch(/^openFiles\s+88\.9% \(8\/9\)\s+FAIL$/m);
    expect(text).toContain('overall: FAIL');
  });

  it('prints a sweep line and one miss line per item', () => {
    const c = comparison({ hanging: tactical(1, 1, 1), openFiles: field(9, 1) });
    expect(formatSweepLine(30, scoreComparisons([c]))).toBe('  30 cp | hanging P 50.0% R 50.0% | cannon P n/a R n/a | confirmed FP 0 | FAIL');
    expect(formatMisses([c])).toEqual([
      `FP hanging p1 [${c.fen}]: fp0`,
      `FN hanging p1 [${c.fen}]: fn0`,
      `DIFF openFiles p1 [${c.fen}]: x0 predicted open, labeled closed`,
    ]);
  });
});
