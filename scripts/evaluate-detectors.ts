// Evaluate the detectors against a labeled position set with native Pikafish.
// Usage: npm run evaluate -- [--labels data/labeled-positions.json] [--depth 14] [--thresholds 30,50,100] [--json out.json]
// Needs PIKAFISH_BIN (and usually PIKAFISH_NNUE). Builds a fact sheet per position and per verdict
// threshold, prints the per-detector table at 50 cp, a threshold sweep, then every miss.
// Exit codes: 0 all targets met, 1 a target missed, 2 bad arguments, invalid labels or a failed run.

import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadFfishNode } from '../src/board/load-ffish-node.js';
import { createRulesOracle, type RulesOracle } from '../src/board/rules-oracle.js';
import { ALL_DETECTORS } from '../src/detectors/all-detectors.js';
import { createNativeTransport } from '../src/engine/native-transport.js';
import { UciEngine } from '../src/engine/uci-engine.js';
import { compareFacts, labelConsistencyErrors, type PositionComparison } from '../src/evaluation/compare-facts.js';
import { validateLabeledPositions, type LabeledPosition } from '../src/evaluation/label-types.js';
import { formatMisses, formatScoreTable, formatSweepLine, scoreComparisons, type ScoreReport } from '../src/evaluation/score-report.js';
import { buildFactSheet } from '../src/fact-sheet/build-fact-sheet.js';

const DEFAULT_THRESHOLD_CP = 50;

function positiveInt(value: string, name: string): number {
  const n = Number(value);
  if (!/^\d+$/.test(value.trim()) || !Number.isInteger(n) || n < 1) throw new Error(`${name} must be a positive integer, got "${value}"`);
  return n;
}

function readArgs(): { labels: string; depth: number; thresholds: number[]; json: string | undefined } {
  const { values } = parseArgs({
    options: {
      labels: { type: 'string', default: 'data/labeled-positions.json' },
      depth: { type: 'string', default: '14' },
      thresholds: { type: 'string', default: '30,50,100' },
      json: { type: 'string' },
    },
  });
  const thresholds = values.thresholds.split(',').map((t) => positiveInt(t, '--thresholds entry'));
  // The table and the exit code are always judged at the default threshold, so make sure it runs.
  if (!thresholds.includes(DEFAULT_THRESHOLD_CP)) thresholds.push(DEFAULT_THRESHOLD_CP);
  thresholds.sort((a, b) => a - b);
  return { labels: values.labels, depth: positiveInt(values.depth, '--depth'), thresholds: [...new Set(thresholds)], json: values.json };
}

/** Parse and validate the label file; throws an error listing every problem. */
function loadLabels(path: string, oracle: RulesOracle): LabeledPosition[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`cannot read labels ${path}: ${(err as Error).message}`);
  }
  const result = validateLabeledPositions(raw, oracle);
  // Consistency checks assume the schema holds, so they run only on a valid file.
  const errors = result.ok ? (raw as LabeledPosition[]).flatMap(labelConsistencyErrors) : result.errors;
  if (errors.length > 0) throw new Error(`invalid labels in ${path}:\n  ${errors.join('\n  ')}`);
  // The cast is safe: validateLabeledPositions has checked every field of every entry.
  return raw as LabeledPosition[];
}

async function main(): Promise<number> {
  const args = readArgs();
  const oracle = createRulesOracle(await loadFfishNode());
  const positions = loadLabels(args.labels, oracle);
  const engine = new UciEngine(createNativeTransport());

  const runs: { thresholdCp: number; comparisons: PositionComparison[]; report: ScoreReport }[] = [];
  try {
    for (const thresholdCp of args.thresholds) {
      const comparisons: PositionComparison[] = [];
      for (const position of positions) {
        const sheet = await buildFactSheet(position.fen, { oracle, engine, detectors: ALL_DETECTORS, depth: args.depth, thresholdCp });
        comparisons.push(compareFacts(sheet, position));
      }
      runs.push({ thresholdCp, comparisons, report: scoreComparisons(comparisons) });
      console.error(`threshold ${thresholdCp} cp: ${positions.length} positions done`);
    }
  } finally {
    engine.close();
  }

  const primary = runs.find((r) => r.thresholdCp === DEFAULT_THRESHOLD_CP);
  if (!primary) throw new Error('default threshold run missing');
  const misses = formatMisses(primary.comparisons);
  console.log(`Detector evaluation: ${args.labels}, depth ${args.depth}, threshold ${DEFAULT_THRESHOLD_CP} cp\n`);
  console.log(formatScoreTable(primary.report));
  console.log('\nThreshold sweep:');
  for (const r of runs) console.log(formatSweepLine(r.thresholdCp, r.report));
  console.log(`\nMisses at ${DEFAULT_THRESHOLD_CP} cp (${misses.length}):`);
  for (const line of misses) console.log(line);

  if (args.json) {
    const out = { labels: args.labels, depth: args.depth, defaultThresholdCp: DEFAULT_THRESHOLD_CP, runs };
    writeFileSync(args.json, JSON.stringify(out, null, 2) + '\n');
  }
  return primary.report.pass ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 2;
  },
);
