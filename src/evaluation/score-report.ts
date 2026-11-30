// Aggregate per-position comparisons into precision, recall and agreement, judge them against the plan
// targets, and format the result as a plain-text table, a threshold sweep line and a miss list.
// A zero denominator gives null ("n/a"). An n/a precision fails only when labels of that kind exist
// (the detector found nothing it should have); an n/a recall means no labels, which never fails.

import {
  FIELD_DETECTORS,
  TACTICAL_DETECTORS,
  type FieldDetector,
  type PositionComparison,
  type TacticalDetector,
} from './compare-facts.js';

export const TARGETS = { precision: 0.9, recall: 0.8, agreement: 0.9, confirmedFalsePositives: 0 } as const;

export interface TacticalScore {
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly falseNegatives: number;
  readonly precision: number | null;
  readonly recall: number | null;
  readonly pass: boolean;
}

export interface FieldScore {
  readonly agreed: number;
  readonly total: number;
  readonly agreement: number | null;
  readonly pass: boolean;
}

export interface ScoreReport {
  readonly positions: number;
  readonly tactical: Readonly<Record<TacticalDetector, TacticalScore>>;
  readonly field: Readonly<Record<FieldDetector, FieldScore>>;
  /** Hanging or cannon threats the engine confirmed although the labels say they are not real. */
  readonly confirmedFalsePositives: number;
  readonly pass: boolean;
}

const ratio = (num: number, den: number): number | null => (den === 0 ? null : num / den);

function tacticalScore(comparisons: readonly PositionComparison[], detector: TacticalDetector): TacticalScore {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const c of comparisons) {
    tp += c[detector].truePositives.length;
    fp += c[detector].falsePositives.length;
    fn += c[detector].falseNegatives.length;
  }
  const precision = ratio(tp, tp + fp);
  const recall = ratio(tp, tp + fn);
  const hasLabels = tp + fn > 0;
  const precisionOk = precision === null ? !hasLabels : precision >= TARGETS.precision;
  const recallOk = recall === null || recall >= TARGETS.recall;
  return { truePositives: tp, falsePositives: fp, falseNegatives: fn, precision, recall, pass: precisionOk && recallOk };
}

function fieldScore(comparisons: readonly PositionComparison[], detector: FieldDetector): FieldScore {
  let agreed = 0;
  let total = 0;
  for (const c of comparisons) {
    agreed += c[detector].agreed;
    total += c[detector].total;
  }
  const agreement = ratio(agreed, total);
  return { agreed, total, agreement, pass: agreement === null || agreement >= TARGETS.agreement };
}

export function scoreComparisons(comparisons: readonly PositionComparison[]): ScoreReport {
  const tactical = {
    hanging: tacticalScore(comparisons, 'hanging'),
    cannonThreats: tacticalScore(comparisons, 'cannonThreats'),
    pins: tacticalScore(comparisons, 'pins'),
  };
  const field = { openFiles: fieldScore(comparisons, 'openFiles'), palaceWeakPoints: fieldScore(comparisons, 'palaceWeakPoints') };
  const confirmedFalsePositives = comparisons.reduce((n, c) => n + c.confirmedFalsePositives.length, 0);
  const pass =
    TACTICAL_DETECTORS.every((d) => tactical[d].pass) &&
    FIELD_DETECTORS.every((d) => field[d].pass) &&
    confirmedFalsePositives <= TARGETS.confirmedFalsePositives;
  return { positions: comparisons.length, tactical, field, confirmedFalsePositives, pass };
}

export const formatPercent = (value: number | null): string => (value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`);
const verdict = (pass: boolean): string => (pass ? 'PASS' : 'FAIL');

/** Per-detector table with the targets and a PASS/FAIL column. */
export function formatScoreTable(report: ScoreReport): string {
  const rows: string[][] = [['detector', 'TP', 'FP', 'FN', 'precision', 'recall', 'agreement', 'result']];
  for (const d of TACTICAL_DETECTORS) {
    const s = report.tactical[d];
    rows.push([d, String(s.truePositives), String(s.falsePositives), String(s.falseNegatives), formatPercent(s.precision), formatPercent(s.recall), '', verdict(s.pass)]);
  }
  for (const d of FIELD_DETECTORS) {
    const s = report.field[d];
    rows.push([d, '', '', '', '', '', `${formatPercent(s.agreement)} (${s.agreed}/${s.total})`, verdict(s.pass)]);
  }
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  const lines = rows.map((r) => r.map((cell, i) => cell.padEnd(widths[i]!)).join('  ').trimEnd());
  const cfpOk = report.confirmedFalsePositives <= TARGETS.confirmedFalsePositives;
  return [
    `positions: ${report.positions}`,
    ...lines,
    `confirmed false positives: ${report.confirmedFalsePositives} (target 0) ${verdict(cfpOk)}`,
    `targets: precision >= ${TARGETS.precision * 100}%, recall >= ${TARGETS.recall * 100}% (hanging, cannonThreats, pins); agreement >= ${TARGETS.agreement * 100}% (openFiles, palaceWeakPoints)`,
    `overall: ${verdict(report.pass)}`,
  ].join('\n');
}

/** One compact line for the threshold sweep; only hanging and cannon verdicts depend on the threshold. */
export function formatSweepLine(thresholdCp: number, report: ScoreReport): string {
  const { hanging, cannonThreats } = report.tactical;
  return [
    `${String(thresholdCp).padStart(4)} cp`,
    `hanging P ${formatPercent(hanging.precision)} R ${formatPercent(hanging.recall)}`,
    `cannon P ${formatPercent(cannonThreats.precision)} R ${formatPercent(cannonThreats.recall)}`,
    `confirmed FP ${report.confirmedFalsePositives}`,
    verdict(report.pass),
  ].join(' | ');
}

/** Every false positive, false negative and field disagreement, one line each, with id and FEN. */
export function formatMisses(comparisons: readonly PositionComparison[]): string[] {
  const lines: string[] = [];
  for (const c of comparisons) {
    const at = `${c.id} [${c.fen}]`;
    for (const d of TACTICAL_DETECTORS) {
      for (const item of c[d].falsePositives) lines.push(`FP ${d} ${at}: ${item}`);
      for (const item of c[d].falseNegatives) lines.push(`FN ${d} ${at}: ${item}`);
    }
    for (const d of FIELD_DETECTORS) {
      for (const x of c[d].disagreements) lines.push(`DIFF ${d} ${at}: ${x.field} predicted ${x.predicted}, labeled ${x.labeled}`);
    }
  }
  return lines;
}
