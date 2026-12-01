// Game facts the board and move lists show, shared by every page that displays a game.

import { squareName } from '../../src/board/board-types.js';
import { parseFen } from '../../src/board/parse-fen.js';
import { moveToVietnamese } from '../../src/coach/index.js';
import type { Game } from '../../src/game/game-record.js';

/** Square of the side to move's general when it is in check, for BoardView.setCheck. */
export function checkSquare(game: Game): string | null {
  if (!game.inCheck) return null;
  const index = game.board.cells.findIndex((piece) => piece?.kind === 'general' && piece.side === game.sideToMove);
  return index < 0 ? null : squareName(index);
}

/** Vietnamese notation of every ply of `game`. */
export function moveListOf(game: Game): string[] {
  let board = parseFen(game.startFen);
  return game.plies.map((ply) => {
    const text = moveToVietnamese(board, ply.move);
    board = ply.board;
    return text;
  });
}
