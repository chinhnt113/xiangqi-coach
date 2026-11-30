// Attack generation with xiangqi geometry.
//
// Semantics: attacksFrom(board, s) lists every square on which the piece at s could capture an enemy
// piece if one stood there, given the current occupancy of every other square. Squares holding the
// piece's own side are included (they count as "defended"), and so are empty squares.
// - Chariot: each ray up to and including the first occupied square.
// - Cannon: each ray past exactly one screen, up to and including the next occupied square. Quiet
//   cannon moves are not attacks; pseudo-legal-moves.ts generates them separately.
// - General: palace steps, plus the enemy general when the two face each other on an open file
//   (flying general). That is the only long-range target a general has.

import {
  SQUARE_COUNT,
  fileOf,
  offsetSquare,
  rankOf,
  type Board,
  type Side,
  type Square,
} from './board-types.js';

type Step = readonly [df: number, dr: number];

export const ORTHOGONAL_STEPS: readonly Step[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL_STEPS: readonly Step[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Horse moves as (leg, target): the leg square must be empty for the jump. */
const HORSE_JUMPS: readonly (readonly [leg: Step, target: Step])[] = [
  [[0, 1], [1, 2]], [[0, 1], [-1, 2]],
  [[0, -1], [1, -2]], [[0, -1], [-1, -2]],
  [[1, 0], [2, 1]], [[1, 0], [2, -1]],
  [[-1, 0], [-2, 1]], [[-1, 0], [-2, -1]],
];

/** Red moves toward rank 9, Black toward rank 0. */
export function forwardStep(side: Side): number {
  return side === 'red' ? 1 : -1;
}

/** True when the square lies inside `side`'s palace (files d..f, ranks 0..2 for Red, 7..9 for Black). */
export function inPalace(side: Side, square: Square): boolean {
  const file = fileOf(square);
  const rank = rankOf(square);
  if (file < 3 || file > 5) return false;
  return side === 'red' ? rank <= 2 : rank >= 7;
}

/** True when the square is on `side`'s half of the board (before the river). */
export function onOwnHalf(side: Side, square: Square): boolean {
  return side === 'red' ? rankOf(square) <= 4 : rankOf(square) >= 5;
}

function stepTargets(from: Square, steps: readonly Step[], keep: (target: Square) => boolean): Square[] {
  const result: Square[] = [];
  for (const [df, dr] of steps) {
    const target = offsetSquare(from, df, dr);
    if (target !== null && keep(target)) result.push(target);
  }
  return result;
}

/** Walk one ray; return the squares after skipping `screens` occupied squares, through the next piece. */
function rayTargets(board: Board, from: Square, [df, dr]: Step, screens: number, out: Square[]): void {
  let skipped = 0;
  for (let s = offsetSquare(from, df, dr); s !== null; s = offsetSquare(s, df, dr)) {
    const occupied = board.cells[s] != null;
    if (skipped === screens) {
      out.push(s);
      if (occupied) return;
    } else if (occupied) {
      skipped += 1;
    }
  }
}

/** The enemy general's square if it faces the general on `from` along an open file, else null. */
function facingGeneral(board: Board, from: Square, side: Side): Square | null {
  for (const dr of [1, -1]) {
    for (let s = offsetSquare(from, 0, dr); s !== null; s = offsetSquare(s, 0, dr)) {
      const piece = board.cells[s];
      if (!piece) continue;
      if (piece.kind === 'general' && piece.side !== side) return s;
      break;
    }
  }
  return null;
}

/** Squares the piece on `from` attacks (see the semantics note at the top). Empty `from` yields []. */
export function attacksFrom(board: Board, from: Square): Square[] {
  const piece = board.cells[from];
  if (!piece) return [];
  const { side } = piece;

  switch (piece.kind) {
    case 'general': {
      const targets = stepTargets(from, ORTHOGONAL_STEPS, (t) => inPalace(side, t));
      const facing = facingGeneral(board, from, side);
      if (facing !== null) targets.push(facing);
      return targets;
    }
    case 'advisor':
      return stepTargets(from, DIAGONAL_STEPS, (t) => inPalace(side, t));
    case 'elephant': {
      const targets: Square[] = [];
      for (const [df, dr] of DIAGONAL_STEPS) {
        const eye = offsetSquare(from, df, dr);
        const target = offsetSquare(from, 2 * df, 2 * dr);
        if (eye === null || target === null) continue;
        if (board.cells[eye] == null && onOwnHalf(side, target)) targets.push(target);
      }
      return targets;
    }
    case 'horse': {
      const targets: Square[] = [];
      for (const [[lf, lr], [tf, tr]] of HORSE_JUMPS) {
        const leg = offsetSquare(from, lf, lr);
        const target = offsetSquare(from, tf, tr);
        if (leg === null || target === null) continue;
        if (board.cells[leg] == null) targets.push(target);
      }
      return targets;
    }
    case 'chariot':
    case 'cannon': {
      const screens = piece.kind === 'cannon' ? 1 : 0;
      const targets: Square[] = [];
      for (const step of ORTHOGONAL_STEPS) rayTargets(board, from, step, screens, targets);
      return targets;
    }
    case 'soldier': {
      const forward = forwardStep(side);
      // Sideways steps only once the soldier has crossed the river. There is no backward move.
      const steps: Step[] = onOwnHalf(side, from) ? [[0, forward]] : [[0, forward], [1, 0], [-1, 0]];
      return stepTargets(from, steps, () => true);
    }
  }
}

/** Squares of `side`'s pieces that attack `target`. */
export function attackersOf(board: Board, target: Square, side: Side): Square[] {
  // ponytail: full scan of 90 squares; fine for 32 pieces, switch to reverse lookups if profiling says so.
  const attackers: Square[] = [];
  for (let s = 0; s < SQUARE_COUNT; s++) {
    if (board.cells[s]?.side === side && attacksFrom(board, s).includes(target)) attackers.push(s);
  }
  return attackers;
}
