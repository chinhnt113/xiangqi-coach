// Game end rules, kept apart from the game record so they read as one list of rules.
//
// Implemented, in order of precedence:
// 1. Resignation: the resigning side loses.
// 2. No legal moves: the side to move loses, in check (checkmate) or not (xiangqi has no stalemate draw).
// 3. Repetition: the current position (placement and side to move) appears for the 3rd time. Draw, unless exactly one side gave check with every one of its moves since the first of those three occurrences: that side loses (simplified perpetual check).
// 4. Sixty-move rule: 60 full moves (120 plies) without a capture is a draw.
//
// Not implemented: the Asian/Chinese chasing rules (perpetual chase of an unprotected piece, mixed check and chase). A perpetual chase ends as an ordinary repetition draw here.

import { opponent, type Board, type Side } from '../board/board-types.js';

export type GameResult = 'ongoing' | 'red_wins' | 'black_wins' | 'draw';

export type GameEndReason =
  | 'checkmate'
  | 'no_legal_moves'
  | 'perpetual_check'
  | 'repetition'
  | 'sixty_move_rule'
  | 'resignation';

/** `reason` is null exactly when `result` is 'ongoing'. */
export interface GameStatus {
  readonly result: GameResult;
  readonly reason: GameEndReason | null;
}

/** Plies without a capture that end the game in a draw: 60 full moves. */
export const NO_CAPTURE_PLY_LIMIT = 120;

/** How many times a position must occur to end the game. */
export const REPETITION_COUNT = 3;

export const ONGOING: GameStatus = { result: 'ongoing', reason: null };

/** The facts about one played move that the end rules need. */
export interface PlyFacts {
  readonly side: Side;
  readonly givesCheck: boolean;
}

/** Input of `evaluateStatus`: positionKeys[i] is the key of the position before plies[i], positionKeys[plies.length] the current one. */
export interface StatusInput {
  readonly current: Board;
  readonly positionKeys: readonly string[];
  readonly plies: readonly PlyFacts[];
  readonly legalMoveCount: number;
  readonly inCheck: boolean;
  readonly resignedBy: Side | null;
}

export function winFor(side: Side): GameResult {
  return side === 'red' ? 'red_wins' : 'black_wins';
}

/** Repetition key of a FEN: piece placement plus side to move; move counters are ignored. */
export function positionKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 2).join(' ');
}

function repetitionStatus(keys: readonly string[], plies: readonly PlyFacts[]): GameStatus | null {
  const current = keys.length - 1;
  const key = keys[current];
  const occurrences = keys.flatMap((other, index) => (other === key ? [index] : []));
  if (occurrences.length < REPETITION_COUNT) return null;

  // The cycle runs from the first of the last three occurrences to now.
  const cycleStart = occurrences[occurrences.length - REPETITION_COUNT] ?? 0;
  const cycle = plies.slice(cycleStart, current);
  const checkedEveryMove = (side: Side): boolean => {
    const moves = cycle.filter((ply) => ply.side === side);
    return moves.length > 0 && moves.every((ply) => ply.givesCheck);
  };
  const redPerpetual = checkedEveryMove('red');
  const blackPerpetual = checkedEveryMove('black');
  if (redPerpetual !== blackPerpetual) {
    return { result: winFor(redPerpetual ? 'black' : 'red'), reason: 'perpetual_check' };
  }
  return { result: 'draw', reason: 'repetition' };
}

/** Status of the current position given the whole history. */
export function evaluateStatus(input: StatusInput): GameStatus {
  const { current } = input;
  if (input.positionKeys.length !== input.plies.length + 1) {
    throw new Error('evaluateStatus needs one position key per ply plus the start position');
  }
  if (input.resignedBy !== null) {
    return { result: winFor(opponent(input.resignedBy)), reason: 'resignation' };
  }
  if (input.legalMoveCount === 0) {
    return { result: winFor(opponent(current.sideToMove)), reason: input.inCheck ? 'checkmate' : 'no_legal_moves' };
  }
  const repetition = repetitionStatus(input.positionKeys, input.plies);
  if (repetition) return repetition;
  if (current.halfmoveClock >= NO_CAPTURE_PLY_LIMIT) return { result: 'draw', reason: 'sixty_move_rule' };
  return ONGOING;
}
