// Open and semi-open files. A file is open with no soldiers on it, semi-open for a side that has no
// soldier on it while the opponent still has one, and closed (no fact) when both sides have a soldier.
// Each fact lists every chariot on the file, of either side, because a chariot is what uses an open file.

import { FILE_COUNT, RANK_COUNT, squareAt } from '../board/board-types.js';
import { pieceRef } from '../fact-sheet/material.js';
import type { Detector, DetectedFact, FileLetter, OpenFileFact, PieceRef } from '../fact-sheet/fact-types.js';

const FILE_LETTERS: readonly FileLetter[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];

function tagsOf(file: FileLetter): OpenFileFact['tags'] {
  if (file === 'e') return ['central'];
  if (file === 'd' || file === 'f') return ['rib'];
  return [];
}

function statusOf(redSoldiers: number, blackSoldiers: number): OpenFileFact['status'] | null {
  if (redSoldiers === 0 && blackSoldiers === 0) return 'open';
  if (redSoldiers === 0) return 'semiOpenForRed';
  if (blackSoldiers === 0) return 'semiOpenForBlack';
  return null;
}

/** One fact per open or semi-open file, files a..i in order; chariots listed from rank 0 upward. */
export const detectOpenFiles: Detector = ({ board }) => {
  const facts: DetectedFact[] = [];
  for (let file = 0; file < FILE_COUNT; file++) {
    const soldiers = { red: 0, black: 0 };
    const chariots: PieceRef[] = [];
    for (let rank = 0; rank < RANK_COUNT; rank++) {
      const square = squareAt(file, rank);
      const piece = square === null ? null : board.cells[square];
      if (!piece || square === null) continue;
      if (piece.kind === 'soldier') soldiers[piece.side] += 1;
      if (piece.kind === 'chariot') chariots.push(pieceRef(board, square));
    }
    const status = statusOf(soldiers.red, soldiers.black);
    const letter = FILE_LETTERS[file];
    if (status === null || letter === undefined) continue;
    facts.push({ type: 'openFile', file: letter, status, chariots, tags: tagsOf(letter) });
  }
  return facts;
};
