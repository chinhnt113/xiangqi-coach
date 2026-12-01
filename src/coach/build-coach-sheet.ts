// The coach sheet: the repository's fact sheet plus, for each engine line, what its first move does (effects) and what the line achieves (goals). Explanations and move reviews read only this.

import { parseFen } from '../board/parse-fen.js';
import type { Board } from '../board/board-types.js';
import type { RulesOracle } from '../board/rules-oracle.js';
import { ALL_DETECTORS } from '../detectors/all-detectors.js';
import type { EngineLine } from '../engine/uci-engine.js';
import { buildFactSheet, type BuildFactSheetOptions } from '../fact-sheet/build-fact-sheet.js';
import type { Detector, FactSheet } from '../fact-sheet/fact-types.js';
import { scoreValue } from './coach-note.js';
import { moveEffects, type MoveEffects } from './move-effects.js';
import { pvGoals, type PvGoals } from './pv-goals.js';

/** One engine line with its move's effects and goals. Scores are from the side to move's point of view. */
export interface CandidateMove {
  readonly move: string;
  readonly scoreCp: number | null;
  readonly mate: number | null;
  readonly wdl: readonly [number, number, number] | null;
  readonly pv: readonly string[];
  /** Centipawns behind the best line (mates count as ±100000); 0 for the best line. */
  readonly lossCp: number;
  readonly effects: MoveEffects;
  readonly goals: PvGoals | null;
}

export interface CoachSheet {
  readonly sheet: FactSheet;
  /** The engine's MultiPV lines, best first; empty without an engine or when the side to move has no move. */
  readonly candidates: readonly CandidateMove[];
}

/** Fact sheet options; `detectors` defaults to every detector of the repository. */
export type CoachSheetOptions = Omit<BuildFactSheetOptions, 'detectors'> & { readonly detectors?: readonly Detector[] };

type LineScore = Pick<EngineLine, 'move' | 'scoreCp' | 'mate' | 'wdl' | 'pv'>;

/** A candidate for `line` played from `board`, measured against a best line worth `bestValue` (see scoreValue). */
export function candidateMove(board: Board, line: LineScore, bestValue: number, oracle: RulesOracle): CandidateMove {
  return {
    move: line.move,
    scoreCp: line.scoreCp,
    mate: line.mate,
    wdl: line.wdl,
    pv: line.pv,
    lossCp: Math.max(0, bestValue - scoreValue(line)),
    effects: moveEffects(board, line.move, oracle),
    goals: pvGoals(board, line.pv, oracle),
  };
}

/** Candidates for every engine line of `sheet`. */
export function candidatesOf(sheet: FactSheet, oracle: RulesOracle): CandidateMove[] {
  const lines = sheet.engine?.lines ?? [];
  const board = parseFen(sheet.fen);
  const bestValue = scoreValue(lines[0]);
  return lines.filter((line) => line.move !== '').map((line) => candidateMove(board, line, bestValue, oracle));
}

/** Builds the fact sheet of `fen` (engine, detectors, verdicts) and the candidates. Throws on an illegal FEN. */
export async function buildCoachSheet(fen: string, options: CoachSheetOptions): Promise<CoachSheet> {
  const sheet = await buildFactSheet(fen, { ...options, detectors: options.detectors ?? ALL_DETECTORS });
  return { sheet, candidates: candidatesOf(sheet, options.oracle) };
}
