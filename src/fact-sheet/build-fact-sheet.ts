// Builds the fact sheet for one position: main engine analysis, static detectors, engine verdicts on threats,
// stable ids and material. The detector list is passed in, so tests and the demo choose which detectors run.

import { parseFen, toFen } from '../board/parse-fen.js';
import type { RulesOracle } from '../board/rules-oracle.js';
import { redPov, type AnalyseOptions, type EngineResult, type UciEngine } from '../engine/uci-engine.js';
import { attachEngineVerdicts } from './engine-verdict.js';
import type { Detector, DetectedFact, Fact, FactSheet } from './fact-types.js';
import { materialCount } from './material.js';

export interface BuildFactSheetOptions {
  readonly oracle: RulesOracle;
  readonly engine: UciEngine | null;
  readonly detectors: readonly Detector[];
  /** Main search depth. Default 14 when `movetime` is not given; with `movetime`, only an explicit depth applies. */
  readonly depth?: number;
  readonly movetime?: number;
  /** MultiPV lines of the main search. Default 5. */
  readonly multipv?: number;
  /** Engine verdict threshold in centipawns (see engine-verdict.ts). */
  readonly thresholdCp?: number;
}

const DEFAULT_DEPTH = 14;
const DEFAULT_MULTIPV = 5;

function mainSearchOptions(options: BuildFactSheetOptions): AnalyseOptions {
  const multipv = options.multipv ?? DEFAULT_MULTIPV;
  if (options.movetime === undefined) return { depth: options.depth ?? DEFAULT_DEPTH, multipv };
  return options.depth === undefined
    ? { movetime: options.movetime, multipv }
    : { depth: options.depth, movetime: options.movetime, multipv };
}

function engineSummary(best: EngineResult, sideToMove: 'red' | 'black'): FactSheet['engine'] {
  const top = best.lines[0];
  const pov = top ? redPov(top, sideToMove === 'red' ? 'w' : 'b') : null;
  return {
    depth: best.depth,
    evalRedPov: { cp: pov?.scoreCp ?? null, mate: pov?.mate ?? null, wdl: pov?.wdl ?? null },
    lines: best.lines,
  };
}

/** Ids f1..fn in detector order. The spread keeps each fact's own variant, so the union stays exact. */
function withIds(facts: readonly DetectedFact[]): Fact[] {
  return facts.map((fact, index): Fact => ({ ...fact, id: `f${index + 1}` }));
}

export async function buildFactSheet(fen: string, options: BuildFactSheetOptions): Promise<FactSheet> {
  const { oracle, engine, detectors } = options;
  const trimmed = fen.trim();
  if (!oracle.isLegalFen(trimmed)) throw new Error(`Invalid xiangqi FEN: ${JSON.stringify(fen)}`);
  const board = parseFen(trimmed);
  // Engine and detectors read the same canonical FEN: Pikafish would also play a trailing "moves ..." list.
  const canonical = toFen(board);

  const best = engine ? await engine.analyse(canonical, mainSearchOptions(options)) : null;
  const detected = detectors.flatMap((detect) => detect({ fen: canonical, board, oracle }));
  const checked = await attachEngineVerdicts(detected, {
    fen: canonical,
    board,
    oracle,
    engine,
    best,
    ...(options.thresholdCp !== undefined ? { thresholdCp: options.thresholdCp } : {}),
  });

  return {
    fen: canonical,
    sideToMove: board.sideToMove,
    engine: best ? engineSummary(best, board.sideToMove) : null,
    material: materialCount(board),
    facts: withIds(checked),
  };
}
