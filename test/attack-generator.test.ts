import { describe, expect, it } from 'vitest';
import {
  SQUARE_COUNT,
  moveToUci,
  parseSquareName,
  squareName,
  type Board,
  type Piece,
  type Side,
} from '../src/board/board-types.js';
import { parseFen } from '../src/board/parse-fen.js';
import { attackersOf, attacksFrom } from '../src/board/attack-generator.js';
import { pseudoLegalTargets } from '../src/board/pseudo-legal-moves.js';
import { isInCheck, legalMoves } from '../src/board/legal-moves.js';

const LETTERS: Readonly<Record<string, Piece['kind']>> = {
  k: 'general', a: 'advisor', b: 'elephant', n: 'horse', r: 'chariot', c: 'cannon', p: 'soldier',
};

/** Board from a square -> FEN letter map, e.g. { e0: 'K', d9: 'k' }. Uppercase is Red. */
function boardOf(placement: Record<string, string>, sideToMove: Side = 'red'): Board {
  const cells: (Piece | null)[] = new Array<Piece | null>(SQUARE_COUNT).fill(null);
  for (const [name, letter] of Object.entries(placement)) {
    const kind = LETTERS[letter.toLowerCase()];
    if (!kind) throw new Error(`bad letter ${letter}`);
    cells[parseSquareName(name)] = { side: letter === letter.toUpperCase() ? 'red' : 'black', kind };
  }
  return { cells, sideToMove, halfmoveClock: 0, fullmoveNumber: 1 };
}

/** Sorted square names attacked from `square`. */
function attacks(board: Board, square: string): string[] {
  return attacksFrom(board, parseSquareName(square)).map(squareName).sort();
}

function targets(board: Board, square: string): string[] {
  return pseudoLegalTargets(board, parseSquareName(square)).map(squareName).sort();
}

// Generals on different files so they never face each other unless a test wants it.
const GENERALS = { e0: 'K', d9: 'k' };

describe('horse', () => {
  it('jumps to all eight squares when no leg is blocked', () => {
    expect(attacks(boardOf({ ...GENERALS, e4: 'N' }), 'e4')).toEqual(['c3', 'c5', 'd2', 'd6', 'f2', 'f6', 'g3', 'g5']);
  });

  it('is blocked by a piece on its leg: b0 with b1 occupied only reaches d1', () => {
    expect(attacks(boardOf({ ...GENERALS, b0: 'N', b1: 'P' }), 'b0')).toEqual(['d1']);
  });

  it('is blocked by an enemy leg piece too', () => {
    expect(attacks(boardOf({ ...GENERALS, e4: 'N', e5: 'p' }), 'e4')).toEqual(['c3', 'c5', 'd2', 'f2', 'g3', 'g5']);
  });
});

describe('elephant', () => {
  it('moves two diagonal steps: c0 reaches a2 and e2', () => {
    expect(attacks(boardOf({ ...GENERALS, c0: 'B' }), 'c0')).toEqual(['a2', 'e2']);
  });

  it('is blocked by a piece on the eye', () => {
    expect(attacks(boardOf({ ...GENERALS, c0: 'B', d1: 'p' }), 'c0')).toEqual(['a2']);
  });

  it('cannot cross the river (red at c4, black at c5)', () => {
    expect(attacks(boardOf({ ...GENERALS, c4: 'B' }), 'c4')).toEqual(['a2', 'e2']);
    expect(attacks(boardOf({ ...GENERALS, c5: 'b' }), 'c5')).toEqual(['a7', 'e7']);
  });
});

describe('advisor', () => {
  it('moves one diagonal step inside the palace', () => {
    expect(attacks(boardOf({ ...GENERALS, e1: 'A' }), 'e1')).toEqual(['d0', 'd2', 'f0', 'f2']);
    expect(attacks(boardOf({ ...GENERALS, d0: 'A' }), 'd0')).toEqual(['e1']);
    expect(attacks(boardOf({ ...GENERALS, f7: 'a' }), 'f7')).toEqual(['e8']);
  });
});

describe('general', () => {
  it('steps orthogonally inside the palace only', () => {
    expect(attacks(boardOf({ e0: 'K', d9: 'k' }), 'e0')).toEqual(['d0', 'e1', 'f0']);
    expect(attacks(boardOf({ d2: 'K', f9: 'k' }), 'd2')).toEqual(['d1', 'e2']);
  });

  it('attacks the enemy general along an open file (flying general)', () => {
    const facing = boardOf({ e0: 'K', e9: 'k' });
    expect(attacks(facing, 'e0')).toContain('e9');
    expect(attacks(facing, 'e9')).toContain('e0');
    expect(isInCheck(facing, 'red')).toBe(true);
  });

  it('does not fly when a piece stands between the generals', () => {
    const blocked = boardOf({ e0: 'K', e9: 'k', e4: 'p' });
    expect(attacks(blocked, 'e0')).not.toContain('e9');
    expect(isInCheck(blocked, 'red')).toBe(false);
  });

  it('never moves onto a file that faces the enemy general', () => {
    const moves = legalMoves(boardOf({ d0: 'K', e9: 'k' })).map(moveToUci);
    expect(moves).not.toContain('d0e0');
    expect(moves.sort()).toEqual(['d0d1']);
  });

  it('keeps a lone blocker between the generals pinned to the file', () => {
    const moves = legalMoves(boardOf({ e0: 'K', e9: 'k', e4: 'C' })).map(moveToUci);
    expect(moves.filter((m) => m.startsWith('e4')).sort()).toEqual(['e4e1', 'e4e2', 'e4e3', 'e4e5', 'e4e6', 'e4e7', 'e4e8']);
  });
});

describe('chariot', () => {
  it('attacks along lines up to and including the first piece of either side', () => {
    const board = boardOf({ ...GENERALS, a0: 'R', a3: 'p', c0: 'N' });
    expect(attacks(board, 'a0')).toEqual(['a1', 'a2', 'a3', 'b0', 'c0']);
    expect(targets(board, 'a0')).toEqual(['a1', 'a2', 'a3', 'b0']);
  });
});

describe('cannon', () => {
  // Cannon on b2; other files are empty apart from what each test places on the b file.
  it('with no screen attacks nothing on that line but can slide', () => {
    const board = boardOf({ ...GENERALS, b2: 'C', b9: 'r' });
    expect(attacks(board, 'b2').filter((s) => s.startsWith('b'))).toEqual([]);
    expect(targets(board, 'b2').filter((s) => s.startsWith('b'))).toEqual(['b0', 'b1', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8']);
  });

  it('with one screen attacks past it up to the next piece', () => {
    const board = boardOf({ ...GENERALS, b2: 'C', b5: 'P', b7: 'r' });
    expect(attacks(board, 'b2').filter((s) => s.startsWith('b'))).toEqual(['b6', 'b7']);
    expect(targets(board, 'b2').filter((s) => s.startsWith('b'))).toEqual(['b0', 'b1', 'b3', 'b4', 'b7']);
  });

  it('with two screens attacks only up to the second one', () => {
    const board = boardOf({ ...GENERALS, b2: 'C', b5: 'P', b6: 'p', b8: 'r' });
    expect(attacks(board, 'b2').filter((s) => s.startsWith('b'))).toEqual(['b6']);
    expect(targets(board, 'b2').filter((s) => s.startsWith('b'))).toEqual(['b0', 'b1', 'b3', 'b4', 'b6']);
  });

  it('defends an own piece beyond the screen but cannot capture it', () => {
    const board = boardOf({ ...GENERALS, b2: 'C', b5: 'p', b7: 'R' });
    expect(attacks(board, 'b2')).toContain('b7');
    expect(targets(board, 'b2')).not.toContain('b7');
  });
});

describe('soldier', () => {
  it('moves only forward before the river', () => {
    expect(attacks(boardOf({ ...GENERALS, e3: 'P' }), 'e3')).toEqual(['e4']);
    expect(attacks(boardOf({ ...GENERALS, c6: 'p' }), 'c6')).toEqual(['c5']);
  });

  it('moves forward or sideways after the river, never backward', () => {
    expect(attacks(boardOf({ ...GENERALS, e5: 'P' }), 'e5')).toEqual(['d5', 'e6', 'f5']);
    expect(attacks(boardOf({ ...GENERALS, c4: 'p' }), 'c4')).toEqual(['b4', 'c3', 'd4']);
  });

  it('on the last rank only moves sideways', () => {
    expect(attacks(boardOf({ ...GENERALS, a9: 'P' }), 'a9')).toEqual(['b9']);
  });
});

describe('attackersOf', () => {
  it('lists every attacker of one side and ignores the other side', () => {
    const board = boardOf({ ...GENERALS, e4: 'p', c3: 'N', e1: 'R', b4: 'C', a4: 'P', i4: 'r' });
    // Red: horse c3 (leg d3 empty), chariot e1 (e2, e3 empty), cannon b4 has no screen toward e4.
    expect(attackersOf(board, parseSquareName('e4'), 'red').map(squareName).sort()).toEqual(['c3', 'e1']);
    expect(attackersOf(board, parseSquareName('e4'), 'black').map(squareName)).toEqual(['i4']);
  });

  it('finds the checking piece in a FEN position', () => {
    const board = parseFen('4k4/9/9/9/9/9/9/9/4R4/3K5 b - - 0 20');
    expect(isInCheck(board, 'black')).toBe(true);
    expect(attackersOf(board, parseSquareName('e9'), 'red').map(squareName)).toEqual(['e1']);
  });
});
