// Engine verdicts for static threats: a detector proposes a capture, the engine confirms or refutes it.
//
// Only `hangingPiece` facts and `direct` `cannonThreat` facts that do not target the general are checked.
// Latent cannon threats and checks stay `unchecked` with reasons `latent` and `targets-general`; the other
// fact types carry no verdict and pass through unchanged.
//
// Rule: a capture is `confirmed` when it scores within `thresholdCp` of line 1, otherwise `refuted` with
// line 1 as the reason. Captures in the MultiPV lines use their line score; others get one extra search. When the attacker is not the side to move,
// the side to move is flipped first (a null move: "if I passed, would the opponent take it?").

import { opponent, parseSquareName, squareName, type Board, type Side } from '../board/board-types.js';
import { isInCheck } from '../board/legal-moves.js';
import { toFen } from '../board/parse-fen.js';
import type { RulesOracle } from '../board/rules-oracle.js';
import type { EngineLine, EngineResult, UciEngine } from '../engine/uci-engine.js';
import type { DetectedFact, EngineVerdict, PieceRef } from './fact-types.js';

export interface EngineVerdictContext {
  readonly fen: string;
  readonly board: Board;
  /** Legality of the flipped position and of each capture move. */
  readonly oracle: RulesOracle;
  readonly engine: UciEngine | null;
  /** The main analysis of `fen`; null when there is no engine. */
  readonly best: EngineResult | null;
  /** A capture within this many centipawns of line 1 counts as confirmed. Default 50. */
  readonly thresholdCp?: number;
  /** Search depth of the null-move check. Default 10. */
  readonly nullMoveDepth?: number;
}

const DEFAULT_THRESHOLD_CP = 50;
const DEFAULT_NULL_MOVE_DEPTH = 10;
const NULL_MOVE_MULTIPV = 5;
/** Depth cap for the extra search that scores a capture outside the MultiPV lines. */
const EXTRA_SEARCH_MAX_DEPTH = 12;
/** Mates map to ±(MATE_VALUE - moves) so they compare with centipawn scores and shorter mates rank higher. */
const MATE_VALUE = 100_000;

type Threat = { readonly attackerSide: Side; readonly captures: readonly string[] };
type ThreatFact = Extract<DetectedFact, { type: 'hangingPiece' | 'cannonThreat' }>;

const unchecked = (reason: string): EngineVerdict => ({ status: 'unchecked', reason });

/** Square of a piece reference such as "C@e2"; throws on a malformed reference. */
function squareOf(ref: PieceRef): string {
  const name = ref.split('@')[1] ?? '';
  return squareName(parseSquareName(name));
}

function sideOf(ref: PieceRef): Side {
  const letter = ref.charAt(0);
  return letter === letter.toUpperCase() ? 'red' : 'black';
}

/** Side-to-move score of a line as one comparable number. A missing line means no legal move, a loss in xiangqi. */
function lineValue(line: Pick<EngineLine, 'scoreCp' | 'mate'> | undefined): number {
  if (!line) return -MATE_VALUE;
  if (line.mate !== null) return line.mate > 0 ? MATE_VALUE - line.mate : -MATE_VALUE - line.mate;
  return line.scoreCp ?? 0;
}

/** The capture moves behind a fact, or the reason it is not checked. */
function threatOf(fact: ThreatFact): Threat | string {
  if (fact.type === 'hangingPiece') {
    const target = squareOf(fact.piece);
    return { attackerSide: opponent(fact.side), captures: fact.attackers.map((a) => squareOf(a) + target) };
  }
  if (fact.kind === 'latent') return 'latent';
  if (fact.targetsGeneral) return 'targets-general';
  return { attackerSide: sideOf(fact.attacker), captures: [squareOf(fact.attacker) + squareOf(fact.target)] };
}

export async function attachEngineVerdicts(
  facts: readonly DetectedFact[],
  ctx: EngineVerdictContext,
): Promise<DetectedFact[]> {
  const { board, oracle, engine, best } = ctx;
  const thresholdCp = ctx.thresholdCp ?? DEFAULT_THRESHOLD_CP;
  const nullMoveDepth = ctx.nullMoveDepth ?? DEFAULT_NULL_MOVE_DEPTH;

  // Analyses are cached per FEN and search settings within this call; facts often share a flipped position.
  const cache = new Map<string, Promise<EngineResult>>();
  const analyse = (searchEngine: UciEngine, fen: string, depth: number, multipv: number): Promise<EngineResult> => {
    const key = `${fen}|${depth}|${multipv}`;
    let pending = cache.get(key);
    if (!pending) {
      pending = searchEngine.analyse(fen, { depth, multipv });
      cache.set(key, pending);
    }
    return pending;
  };

  /** Applies the threshold rule to `captures` in the position `fen`, whose analysis is `result`. */
  const judge = async (searchEngine: UciEngine, fen: string, result: EngineResult, captures: readonly string[]) => {
    const legal = new Set(oracle.legalMoves(fen));
    const candidates = captures.filter((move) => legal.has(move));
    if (candidates.length === 0) return unchecked('capture-illegal');
    const top = result.lines[0];
    if (!top) return unchecked('no-engine-line');
    // Every line loses to mate: mate scores sit a few points apart, so the threshold cannot tell captures apart.
    if (top.mate !== null && top.mate < 0) return unchecked('lost-position');
    const bestValue = lineValue(top);

    // Several attackers: judge the best-scoring capture. Any capture in MultiPV outranks one outside it.
    const inLines = result.lines.filter((line) => candidates.includes(line.move));
    if (inLines.length > 0) {
      const pick = inLines.reduce((a, b) => (lineValue(b) > lineValue(a) ? b : a));
      const lossCp = Math.max(0, bestValue - lineValue(pick));
      return lossCp <= thresholdCp
        ? ({ status: 'confirmed', line: pick.pv, lossCp } as const)
        : ({ status: 'refuted', line: top.pv, lossCp } as const);
    }

    // Outside MultiPV: measure each capture with one more search and apply the same threshold. UciEngine
    // exposes no `go searchmoves`, so search the position after the capture one ply shallower and negate
    // its score. The depth is capped so a deep movetime search (WASM) does not make this step slow.
    const extraDepth = Math.max(1, Math.min(result.depth - 1, EXTRA_SEARCH_MAX_DEPTH));
    let captureValue = -Infinity;
    let captureLine: readonly string[] = [];
    for (const move of candidates) {
      const after = await analyse(searchEngine, oracle.playMoves(fen, [move]), extraDepth, 1);
      const value = -lineValue(after.lines[0]);
      if (value > captureValue) {
        captureValue = value;
        captureLine = [move, ...(after.lines[0]?.pv ?? [])];
      }
    }
    const lossCp = Math.max(0, bestValue - captureValue);
    return lossCp <= thresholdCp
      ? ({ status: 'confirmed', line: captureLine, lossCp } as const)
      : ({ status: 'refuted', line: top.pv, lossCp } as const);
  };

  const verdictFor = async (fact: ThreatFact): Promise<EngineVerdict> => {
    const threat = threatOf(fact);
    if (typeof threat === 'string') return unchecked(threat);
    if (!engine || !best) return unchecked('no-engine');
    if (threat.attackerSide === board.sideToMove) return judge(engine, ctx.fen, best, threat.captures);

    // Null move. A side in check cannot pass, and the flipped position would let the attacker take the general.
    if (isInCheck(board, board.sideToMove)) return unchecked('side-in-check');
    const flipped = toFen({ ...board, sideToMove: threat.attackerSide });
    if (!oracle.isLegalFen(flipped)) return unchecked('side-in-check');
    const result = await analyse(engine, flipped, nullMoveDepth, NULL_MOVE_MULTIPV);
    return judge(engine, flipped, result, threat.captures);
  };

  const out: DetectedFact[] = [];
  for (const fact of facts) {
    if (fact.type === 'hangingPiece' || fact.type === 'cannonThreat') out.push({ ...fact, engine: await verdictFor(fact) });
    else out.push(fact);
  }
  return out;
}
