// Vietnamese move notation and piece names.
import { describe, expect, it } from 'vitest';
import { parseFen } from '../../src/board/parse-fen.js';
import { lineToVietnamese, moveToVietnamese, pieceNamer, pieceOfRef } from '../../src/coach/vietnamese-notation.js';

const START = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR';

describe('moveToVietnamese', () => {
  it("writes each piece kind for both sides, files numbered from the mover's right", () => {
    const red = parseFen(`${START} w`);
    const black = parseFen(`${START} b`);
    const cases: [typeof red, string, string][] = [
      [red, 'h2e2', 'Pháo 2 bình 5'], [red, 'b0c2', 'Mã 8 tiến 7'], [red, 'a0a1', 'Xe 9 tiến 1'],
      [red, 'g3g4', 'Tốt 3 tiến 1'], [red, 'd0e1', 'Sĩ 6 tiến 5'], [red, 'c0e2', 'Tượng 7 tiến 5'], [red, 'e0e1', 'Tướng 5 tiến 1'],
      [black, 'b9c7', 'Mã 2 tiến 3'], [black, 'h7e7', 'Pháo 8 bình 5'], [black, 'i9i8', 'Xe 9 tiến 1'],
    ];
    for (const [board, uci, vi] of cases) expect(moveToVietnamese(board, uci), uci).toBe(vi);
  });

  it('writes retreats, and front and rear when two same pieces share a file', () => {
    const red = parseFen('rn1akabCr/9/b5c2/p1p1p1p1p/1c5C1/9/P1P1P1P1P/9/4A4/RNBAK1BNR w');
    expect(moveToVietnamese(red, 'h9h6')).toBe('Pháo trước thoái 3');
    expect(moveToVietnamese(red, 'h5e5')).toBe('Pháo sau bình 5');
    const black = parseFen('4k4/9/4c4/9/4c4/9/9/9/9/3K5 b'); // Black's front piece is the lower rank
    expect(moveToVietnamese(black, 'e5e3')).toBe('Pháo trước tiến 2');
    expect(moveToVietnamese(black, 'e7d7')).toBe('Pháo sau bình 4');
  });

  it('tags each move of a line with its side and what it takes', () => {
    expect(lineToVietnamese(parseFen(`${START} w`), ['h2e2', 'h9g7'])).toBe('đỏ Pháo 2 bình 5, đen Mã 8 tiến 7');
    expect(lineToVietnamese(parseFen('4k4/9/9/9/2n6/9/9/9/9/2RK5 w'), ['c0c5', 'e9e8'])).toBe('đỏ Xe 7 tiến 5 (ăn mã), đen Tướng 5 tiến 1');
  });
});

describe('pieceNamer', () => {
  it('names a piece by kind and colour, adding the owner-side file only when two same pieces appear together', () => {
    const redCannonLeft = pieceOfRef('C@b2');
    const redCannonRight = pieceOfRef('C@h2');
    const blackCannon = pieceOfRef('c@b7');
    expect(pieceNamer([redCannonLeft, blackCannon])(redCannonLeft)).toBe('pháo đỏ');
    const both = pieceNamer([redCannonLeft, redCannonRight, blackCannon]);
    expect([both(redCannonLeft), both(redCannonRight), both(blackCannon)]).toEqual(['pháo đỏ cột 8', 'pháo đỏ cột 2', 'pháo đen']);
    // Black counts files from its own right: b is its file 2.
    const blackHorses = pieceNamer([pieceOfRef('n@b9'), pieceOfRef('n@h9')]);
    expect(blackHorses(pieceOfRef('n@b9'))).toBe('mã đen cột 2');
  });

  it('adds front and rear when the two pieces share a file', () => {
    const front = pieceOfRef('C@h9');
    const rear = pieceOfRef('C@h5');
    const name = pieceNamer([rear, front]);
    expect([name(front), name(rear)]).toEqual(['pháo đỏ cột 2 trước', 'pháo đỏ cột 2 sau']);
  });

  it('rejects a malformed piece reference', () => {
    expect(() => pieceOfRef('X@e2')).toThrow(/Invalid piece reference/);
    expect(() => pieceOfRef('C@z9')).toThrow();
  });
});
