// Reviews moves a player made: how much each lost against the engine's best move, and which engine-checked fact explains the loss. Built on the coach sheet of the position before the move.
//
// Grading uses the drop in expected score from Pikafish's WDL (win 1, draw 0.5, loss 0), with lichess's steps. Rules on top:
// - Mates: walking into a forced mate is a blunder, missing one is a mistake.
// - Material floor: points the played line gives up against the best line set a minimum grade, but only when the cp loss confirms it (the two lines can end at different plies, so a piece lost a move earlier would otherwise count against this one).
// - Decided game: when both lines are at the same end (expected score 0.95 or more for the same side) WDL is saturated, so the grade comes from cp and material, and a cp loss alone is at most an inaccuracy.
// - Game end: a move that ends the game under the app's rules (src/game/game-status.ts: mate, no legal move, repetition, perpetual check, 60-move rule) is scored by that result, never by a search of the position after it. The engine sees only a FEN, so it cannot know a repetition, and Pikafish refuses a 60-move counter above 119.

import { parseFen } from '../board/parse-fen.js';
import type { Side } from '../board/board-types.js';
import type { EngineLine, UciEngine } from '../engine/uci-engine.js';
import { createGame, playMove, type Game } from '../game/game-record.js';
import { positionKey, winFor, type GameEndReason, type GameStatus } from '../game/game-status.js';
import { buildCoachSheet, candidateMove, type CandidateMove, type CoachSheet, type CoachSheetOptions } from './build-coach-sheet.js';
import { captureClaims, type CaptureClaim } from './capture-claims.js';
import { expectedScore, MATE_VALUE, scoreValue } from './coach-note.js';

export type MoveGrade = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
type Steps = Readonly<Record<Exclude<MoveGrade, 'best'>, number>>;

/** Drop in expected score where each grade starts: lichess's 10/20/30% winning-chance steps on a 0..1 scale. */
export const EXPECTED_DROP: Steps = { good: 0.02, inaccuracy: 0.05, mistake: 0.1, blunder: 0.15 };
/** Centipawn steps, used when a line has no WDL or the game is decided. */
export const LOSS_CP: Steps = { good: 20, inaccuracy: 50, mistake: 120, blunder: 250 };
/** Material points given up against the best line, as a grade floor (applies only when the cp loss is at least LOSS_CP.inaccuracy). */
export const MATERIAL_POINTS: Steps = { good: Infinity, inaccuracy: 1, mistake: 1.5, blunder: 3 };
/** A verified capture counts as missed only if it scored this much better than the move played. */
export const MISSED_CAPTURE_CP = 50;
/** Expected score from which a line counts as decided. */
export const DECIDED = 0.95;
/** Plies of a line kept in a reason. */
const REASON_PLIES = 8;

export type ReviewReason =
  | { readonly kind: 'allows_mate'; readonly moves: number; readonly line: readonly string[] }
  | { readonly kind: 'missed_mate'; readonly moves: number; readonly line: readonly string[] }
  | { readonly kind: 'fell_into_trap'; readonly claim: CaptureClaim; readonly line: readonly string[] }
  | { readonly kind: 'ignored_threat'; readonly claim: CaptureClaim }
  | { readonly kind: 'missed_capture'; readonly claim: CaptureClaim }
  | { readonly kind: 'loses_material'; readonly amount: number; readonly line: readonly string[] }
  /** The move ended the game in a draw or a loss while playing on was better. */
  | { readonly kind: 'ends_game'; readonly reason: GameEndReason }
  | { readonly kind: 'positional' };
export type ReasonKind = ReviewReason['kind'];

export interface MoveReview {
  /** Canonical FEN before the move. */
  readonly fen: string;
  readonly move: string;
  readonly side: Side;
  /** Full move number from the FEN. */
  readonly moveNumber: number;
  readonly grade: MoveGrade;
  /** Centipawns behind the best move (mates count as ±100000). */
  readonly lossCp: number;
  /** Drop in expected score; null when either line has no WDL. */
  readonly expectedDrop: number | null;
  readonly decided: boolean;
  readonly played: CandidateMove;
  readonly best: CandidateMove;
  /** Empty for best and good moves. */
  readonly reasons: readonly ReviewReason[];
  /**
   * The move's only faults are a missed capture or mate, and it scores within MISSED_CAPTURE_CP of the best move that is not one of those: the coach tells it as a missed chance, not as a move that spoiled anything. Absent on reviews stored before this field existed.
   */
  readonly missedChance?: boolean;
}

/**
 * Coach sheet options with a required engine. Default depth 12 when neither depth nor movetime is given; MultiPV 5.
 * `game` is the game record at the reviewed position, so repetition and perpetual check are judged with the moves played before it; without it the position is judged as a new game.
 */
export type ReviewOptions = Omit<CoachSheetOptions, 'engine'> & { readonly engine: UciEngine; readonly game?: Game };

const RANK: readonly MoveGrade[] = ['best', 'good', 'inaccuracy', 'mistake', 'blunder'];
const worse = (a: MoveGrade, b: MoveGrade): MoveGrade => (RANK.indexOf(a) >= RANK.indexOf(b) ? a : b);
const graded = (x: number, steps: Steps): MoveGrade =>
  x >= steps.blunder ? 'blunder' : x >= steps.mistake ? 'mistake' : x >= steps.inaccuracy ? 'inaccuracy' : x >= steps.good ? 'good' : 'best';

type Mate = 'allowed' | 'missed' | null;

function gradeOf(o: { isBest: boolean; drop: number | null; lossCp: number; decided: boolean; materialLoss: number | null; mate: Mate }): MoveGrade {
  if (o.isBest) return 'best';
  if (o.mate === 'allowed') return 'blunder';
  if (o.mate === 'missed') return 'mistake';
  const byScore = o.decided || o.drop === null ? graded(o.lossCp, LOSS_CP) : graded(o.drop, EXPECTED_DROP);
  const byMaterial = o.materialLoss !== null && o.lossCp >= LOSS_CP.inaccuracy ? graded(o.materialLoss, MATERIAL_POINTS) : 'best';
  const capped = o.decided && RANK.indexOf(byScore) > RANK.indexOf('inaccuracy') ? 'inaccuracy' : byScore;
  return worse(capped, byMaterial);
}

/** Which end a line is at: 1 decided for us, -1 decided against us, 0 open. */
const end = (wdl: CandidateMove['wdl']): number => {
  if (!wdl) return 0;
  const e = expectedScore(wdl);
  return e >= DECIDED ? 1 : e <= 1 - DECIDED ? -1 : 0;
};

/** The played move's line when it is not among the engine's lines: search the position after it one ply shallower and turn the score around. */
async function searchPlayed(coach: CoachSheet, move: string, options: ReviewOptions, bestValue: number): Promise<CandidateMove> {
  const { sheet } = coach;
  const after = options.oracle.playMoves(sheet.fen, [move]);
  if (!options.oracle.isLegalFen(after)) throw new Error('The position after the played move cannot be searched');
  const depth = Math.max(1, (sheet.engine?.depth ?? 1) - 1);
  const reply = (await options.engine.analyse(after, { depth, multipv: 1 })).lines[0];
  // No reply line: the opponent has no legal move, so the played move mates.
  const line = reply
    ? {
        move,
        scoreCp: reply.scoreCp === null ? null : -reply.scoreCp,
        // The opponent's "mated in n" is our mate in n + 1, counting the move played.
        mate: reply.mate === null ? null : reply.mate > 0 ? -reply.mate : -reply.mate + 1,
        wdl: reply.wdl ? ([reply.wdl[2], reply.wdl[1], reply.wdl[0]] as [number, number, number]) : null,
        pv: [move, ...reply.pv],
      }
    : { move, scoreCp: null, mate: 1, wdl: [1000, 0, 0] as [number, number, number], pv: [move] };
  return candidateMove(parseFen(sheet.fen), line, bestValue, options.oracle);
}

type Line = Pick<EngineLine, 'move' | 'scoreCp' | 'mate' | 'wdl' | 'pv'>;

/** The line of a move that ends the game, scored by the result from the mover's view: a win as mate in 1, a loss as the worst score. */
function endedLine(move: string, status: GameStatus, mover: Side): Line {
  if (status.result === 'draw') return { move, scoreCp: 0, mate: null, wdl: [0, 1000, 0], pv: [move] };
  return status.result === winFor(mover) ? { move, scoreCp: null, mate: 1, wdl: [1000, 0, 0], pv: [move] } : { move, scoreCp: -MATE_VALUE, mate: null, wdl: [0, 0, 1000], pv: [move] };
}

/** The coach sheet with every candidate that ends the game scored by its result, sorted best first again. Unchanged when no candidate ends the game. */
function withGameEnds(coach: CoachSheet, endOf: (move: string) => GameStatus | null, oracle: ReviewOptions['oracle']): CoachSheet {
  const { sheet, candidates } = coach;
  const lines: (CandidateMove | Line)[] = candidates.map((c) => {
    const status = endOf(c.move);
    return status ? endedLine(c.move, status, sheet.sideToMove) : c;
  });
  if (lines.every((line, i) => line === candidates[i])) return coach;
  const sorted = lines.sort((a, b) => scoreValue(b) - scoreValue(a)); // stable: engine order among equals
  const bestValue = scoreValue(sorted[0]);
  const board = parseFen(sheet.fen);
  return {
    sheet,
    candidates: sorted.map((line) => ('effects' in line ? { ...line, lossCp: Math.max(0, bestValue - scoreValue(line)) } : candidateMove(board, line, bestValue, oracle))),
  };
}

/** Engine-checked facts that explain why the played move falls short of the best one. */
function reasonsFor(coach: CoachSheet, played: CandidateMove, best: CandidateMove, mate: Mate, ended: GameStatus | null): ReviewReason[] {
  const out: ReviewReason[] = [];
  if (ended?.reason && ended.result !== winFor(coach.sheet.sideToMove)) out.push({ kind: 'ends_game', reason: ended.reason });
  const claims = captureClaims(coach.sheet);
  const bestValue = scoreValue(best);
  const playedValue = scoreValue(played);
  if (mate === 'allowed' && played.mate !== null) out.push({ kind: 'allows_mate', moves: -played.mate, line: played.pv.slice(0, REASON_PLIES) });
  if (mate === 'missed' && best.mate !== null) out.push({ kind: 'missed_mate', moves: best.mate, line: best.pv.slice(0, REASON_PLIES) });
  const trap = claims.find((c) => c.owner === 'ours' && c.status === 'refuted' && c.move === played.move);
  if (trap) out.push({ kind: 'fell_into_trap', claim: trap, line: played.pv.slice(0, REASON_PLIES) });

  const landed = played.move.slice(2, 4);
  for (const claim of claims) {
    if (claim.status !== 'confirmed') continue;
    const square = claim.target.square;
    // Ignored only when the best move answers the threat; otherwise letting it go was right.
    if (claim.owner === 'theirs' && !played.effects.rescues.includes(square) && best.effects.rescues.includes(square)) {
      out.push({ kind: 'ignored_threat', claim });
    } else if (claim.owner === 'ours' && square !== landed && bestValue - claim.lossCp - playedValue >= MISSED_CAPTURE_CP) {
      out.push({ kind: 'missed_capture', claim });
    }
  }
  // The engine's reply takes material, more than the best line gives up. A mating line already says it all.
  const goals = played.goals;
  const given = (best.goals?.materialGain ?? 0) - (goals?.materialGain ?? 0);
  if (!trap && mate !== 'allowed' && goals && goals.materialGain <= -1 && given >= 1) {
    out.push({ kind: 'loses_material', amount: -goals.materialGain, line: goals.line });
  }
  if (!out.length) out.push({ kind: 'positional' });
  return out;
}

const MISSED_KINDS: ReadonlySet<ReasonKind> = new Set(['missed_capture', 'missed_mate']);

/** See MoveReview.missedChance. Comparing with the best move that skips the missed capture or mate (not with a fixed score) keeps a move that also threw away a won game from reading as harmless. */
function missedChance(coach: CoachSheet, played: CandidateMove, grade: MoveGrade, reasons: readonly ReviewReason[]): boolean {
  if ((grade !== 'mistake' && grade !== 'blunder') || !reasons.length || !reasons.every((r) => MISSED_KINDS.has(r.kind))) return false;
  const missed = new Set(reasons.map((r) => (r.kind === 'missed_capture' ? r.claim.move : coach.candidates[0]?.move)));
  const other = coach.candidates.find((c) => !missed.has(c.move));
  return other !== undefined && scoreValue(played) >= scoreValue(other) - MISSED_CAPTURE_CP;
}

/** Reviews `move` played in `fen`. Throws on an illegal FEN or move. */
export async function reviewMove(fen: string, move: string, options: ReviewOptions): Promise<MoveReview> {
  const searchOptions: ReviewOptions = { multipv: 5, ...options, ...(options.depth === undefined && options.movetime === undefined ? { depth: 12 } : {}) };
  const engineSheet = await buildCoachSheet(fen, searchOptions);
  const { sheet } = engineSheet;
  if (!options.oracle.legalMoves(sheet.fen).includes(move)) throw new Error(`Illegal move ${move} in the reviewed position`);
  const game = options.game ?? createGame(sheet.fen);
  if (positionKey(game.fen) !== positionKey(sheet.fen)) throw new Error('The game record is not at the reviewed position');
  const endOf = (m: string): GameStatus | null => {
    const status = playMove(game, m).status;
    return status.result === 'ongoing' ? null : status;
  };
  const coach = withGameEnds(engineSheet, endOf, options.oracle);
  const best = coach.candidates[0];
  if (!best) throw new Error('The engine returned no line for the reviewed position');
  const ended = endOf(move);
  const board = parseFen(sheet.fen);
  const played =
    coach.candidates.find((c) => c.move === move) ??
    (ended ? candidateMove(board, endedLine(move, ended, sheet.sideToMove), scoreValue(best), options.oracle) : await searchPlayed(coach, move, searchOptions, scoreValue(best)));

  const drop = best.wdl && played.wdl ? Math.max(0, expectedScore(best.wdl) - expectedScore(played.wdl)) : null;
  // Decided only when both moves sit at the same end: a drop from a sure win to a draw is the biggest mistake there is.
  const decided = end(best.wdl) !== 0 && end(best.wdl) === end(played.wdl);
  const materialLoss = best.goals && played.goals ? best.goals.materialGain - played.goals.materialGain : null;
  const bestMates = best.mate !== null && best.mate > 0;
  const bestMated = best.mate !== null && best.mate < 0;
  // A move that ends the game in a draw or a loss is told as that (reason ends_game), not as a mate missed; a loss it could avoid grades like walking into mate, unless the best line is mated too.
  const endedBadly = ended !== null && ended.result !== winFor(sheet.sideToMove);
  const mate: Mate = endedBadly
    ? ended.result !== 'draw' && played.lossCp > 0 && !bestMated
      ? 'allowed'
      : null
    : played.mate !== null && played.mate < 0 && !bestMated
      ? 'allowed'
      : bestMates && !(played.mate !== null && played.mate > 0)
        ? 'missed'
        : null;
  const grade = gradeOf({ isBest: move === best.move, drop, lossCp: played.lossCp, decided, materialLoss, mate });
  const reasons = grade === 'best' || grade === 'good' ? [] : reasonsFor(coach, played, best, mate, ended);

  return {
    fen: sheet.fen,
    move,
    side: sheet.sideToMove,
    moveNumber: parseFen(sheet.fen).fullmoveNumber,
    grade,
    lossCp: played.lossCp,
    expectedDrop: drop,
    decided,
    played,
    best,
    reasons,
    missedChance: missedChance(coach, played, grade, reasons),
  };
}
