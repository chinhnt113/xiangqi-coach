// Absolute pins for both sides, found by difference.
//
// A piece X (not the general) is pinned by an enemy piece P when P does not attack X's general now but
// would attack it once X leaves its square. Lifting X off the board and diffing the general's attackers
// finds every such P, whatever kind of line X blocks:
// - chariot or cannon along a file or rank (`line`); with general, X, Y, enemy cannon on one line, both X
//   and Y are pinned because lifting either leaves the cannon exactly one screen;
// - the enemy general facing on an open file (`flyingGeneral`);
// - a horse whose leg square X occupies (`horseLeg`).
//
// Why lifting X instead of replaying each move X rejects: a rejected move can also expose the general
// for reasons unrelated to X's old square (X lands on the cannon line as its screen, or X captures a
// piece that blocked an enemy line). Those are bad moves, not pins. Lifting X isolates the vacated square,
// and it also covers pieces with no pseudo-legal moves at all and pieces that may only slide along the
// pin line. It reads the geometry only, so the side to move does not matter and no flip is needed.

import { SQUARE_COUNT, fileOf, opponent, type Board, type Piece, type Side, type Square } from '../board/board-types.js';
import { attackersOf } from '../board/attack-generator.js';
import { findGeneral } from '../board/legal-moves.js';
import { pieceRef } from '../fact-sheet/material.js';
import type { Detector, DetectedFact, PinFact } from '../fact-sheet/fact-types.js';

const FILE_E = 4;

type PinKind = PinFact['kind'];

/** Pin kind implied by the pinner's piece kind, or null for pieces whose attacks a blocker cannot hide. */
function pinKind(pinner: Piece): PinKind | null {
  switch (pinner.kind) {
    case 'chariot':
    case 'cannon':
      return 'line';
    case 'general':
      return 'flyingGeneral';
    case 'horse':
      return 'horseLeg';
    default:
      return null; // advisors, elephants and soldiers step; nothing stands between them and a target
  }
}

/** Board with the piece on `square` removed. Side to move and counters are irrelevant to attacks. */
function withoutPiece(board: Board, square: Square): Board {
  const cells: (Piece | null)[] = [...board.cells];
  cells[square] = null;
  return { ...board, cells };
}

/** Pins of `side`'s pieces against `side`'s own general. */
function pinsOf(board: Board, side: Side): DetectedFact[] {
  const general = findGeneral(board, side);
  if (general === null) return [];
  const enemy = opponent(side);
  const attackingNow = new Set(attackersOf(board, general, enemy));
  const facts: DetectedFact[] = [];

  for (let square = 0; square < SQUARE_COUNT; square++) {
    const piece = board.cells[square];
    if (!piece || piece.side !== side || piece.kind === 'general') continue;
    const lifted = withoutPiece(board, square);
    for (const pinnerSquare of attackersOf(lifted, general, enemy)) {
      if (attackingNow.has(pinnerSquare)) continue; // already giving check: X does not block it
      const pinner = board.cells[pinnerSquare];
      const kind = pinner ? pinKind(pinner) : null;
      if (kind === null) continue;
      facts.push({
        type: 'pin',
        kind,
        pinned: pieceRef(board, square),
        pinner: pieceRef(board, pinnerSquare),
        centralFile: fileOf(square) === FILE_E && fileOf(pinnerSquare) === FILE_E,
      });
    }
  }
  return facts;
}

/**
 * One fact per (pinned, pinner) pair, Red's pins first, then Black's, each in board-square order.
 * Lifting one piece yields each pinner at most once, so the pairs are unique by construction.
 */
export const detectLinePins: Detector = ({ board }) => [...pinsOf(board, 'red'), ...pinsOf(board, 'black')];
