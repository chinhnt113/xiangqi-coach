// Engine-checked captures read from a fact sheet, one per target piece. This is the only place the coach learns whether a capture wins or loses: material claims in notes and reviews quote these verdicts and their lossCp, never the static detectors alone.
//
// Mapping onto the engine verdicts of fact-sheet/engine-verdict.ts:
// - owner "ours" (the side to move attacks): confirmed is a capture that scores within the threshold of the best move, refuted one that does not.
// - owner "theirs" (the side to move's piece is attacked): judged after a null move. Confirmed is a real threat; refuted is a false alarm.
// Facts the engine left unchecked produce no claim, and neither do refuted cannon threats (see claimOf).

import { fileOf, offsetSquare, parseSquareName, rankOf, type Board } from '../board/board-types.js';
import { parseFen } from '../board/parse-fen.js';
import type { EngineVerdict, Fact, FactSheet, PieceRef } from '../fact-sheet/fact-types.js';
import { pieceAt, pieceOfRef, type PieceOnSquare } from './vietnamese-notation.js';

export interface CaptureClaim {
  /** Id of the fact sheet fact behind the claim. */
  readonly factId: string;
  /** "ours": the side to move can play the capture now. "theirs": the opponent could, if the side to move passed. */
  readonly owner: 'ours' | 'theirs';
  /** The capture in UCI. */
  readonly move: string;
  readonly attacker: PieceOnSquare;
  readonly target: PieceOnSquare;
  /** The piece a cannon jumps over, if the attacker is a cannon. */
  readonly screen: PieceOnSquare | null;
  readonly status: 'confirmed' | 'refuted';
  /** Centipawns the capture loses against the attacker's best move (engine verdict). */
  readonly lossCp: number;
  /** Why the static detector flagged the target, when it was a hanging piece. */
  readonly why: 'undefended' | 'cheaper-attacker' | null;
}

const squareOfRef = (ref: PieceRef): string => pieceOfRef(ref).square;

/** The first piece between a cannon and its target, or null. */
function screenBetween(board: Board, from: string, to: string): PieceOnSquare | null {
  const a = parseSquareName(from);
  const b = parseSquareName(to);
  const df = Math.sign(fileOf(b) - fileOf(a));
  const dr = Math.sign(rankOf(b) - rankOf(a));
  for (let s = offsetSquare(a, df, dr); s !== null && s !== b; s = offsetSquare(s, df, dr)) {
    if (board.cells[s]) return pieceAt(board, s);
  }
  return null;
}

/** The attacker a verdict is about. Several attackers: the confirmed line's first move, or for a refuted capture the one the engine listed in its lines. */
function chooseAttacker(attackers: readonly string[], target: string, verdict: EngineVerdict, sheet: FactSheet, owner: CaptureClaim['owner']): string | undefined {
  const moves = attackers.map((a) => a + target);
  if (verdict.status === 'confirmed') {
    const first = verdict.line?.[0];
    if (first && moves.includes(first)) return first.slice(0, 2);
  } else if (owner === 'ours') {
    const listed = sheet.engine?.lines.find((line) => moves.includes(line.move));
    if (listed) return listed.move.slice(0, 2);
  }
  // ponytail: with several attackers and no line naming one, the first is named; the verdict judged the best of them.
  return attackers[0];
}

function claimOf(fact: Fact, sheet: FactSheet, board: Board): CaptureClaim | null {
  if (fact.type !== 'hangingPiece' && fact.type !== 'cannonThreat') return null;
  const verdict = fact.engine;
  if (verdict.status === 'unchecked') return null;
  if (fact.type === 'cannonThreat' && (fact.kind !== 'direct' || fact.targetsGeneral)) return null;
  // A refuted cannon capture of a piece that is not hanging is not news: a defended piece attacked by a dearer piece is the normal case, and in the start position it would add two traps and two false alarms before the first move.
  if (fact.type === 'cannonThreat' && verdict.status === 'refuted') return null;

  const target = fact.type === 'hangingPiece' ? squareOfRef(fact.piece) : squareOfRef(fact.target);
  const targetPiece = pieceAt(board, target);
  const owner = targetPiece.side === sheet.sideToMove ? 'theirs' : 'ours';
  const attackers = fact.type === 'hangingPiece' ? fact.attackers.map(squareOfRef) : [squareOfRef(fact.attacker)];
  const from = chooseAttacker(attackers, target, verdict, sheet, owner);
  if (from === undefined) return null;
  const attacker = pieceAt(board, from);
  return {
    factId: fact.id,
    owner,
    move: from + target,
    attacker,
    target: targetPiece,
    screen: attacker.kind === 'cannon' ? screenBetween(board, from, target) : null,
    status: verdict.status,
    lossCp: verdict.lossCp ?? 0,
    why: fact.type === 'hangingPiece' ? (fact.defenders.length === 0 ? 'undefended' : 'cheaper-attacker') : null,
  };
}

/** One claim per target piece: the capture the engine liked best (lowest lossCp), in fact order. */
export function captureClaims(sheet: FactSheet): CaptureClaim[] {
  const board = parseFen(sheet.fen);
  const best = new Map<string, CaptureClaim>();
  for (const fact of sheet.facts) {
    const claim = claimOf(fact, sheet, board);
    if (!claim) continue;
    const seen = best.get(claim.target.square);
    if (!seen || claim.lossCp < seen.lossCp) best.set(claim.target.square, claim);
  }
  return [...best.values()];
}

/** UCI square names of a claim worth highlighting. */
export function claimSquares(claim: CaptureClaim): string[] {
  return [claim.attacker.square, claim.target.square, ...(claim.screen ? [claim.screen.square] : [])];
}
