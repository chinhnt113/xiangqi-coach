// Vietnamese notes on a position, written for the side to move ("bạn"), in reading order: what needs attention now first, background last.

import { opponent, parseUciMove, type Board } from '../board/board-types.js';
import { attackersOf } from '../board/attack-generator.js';
import { applyMove, findGeneral } from '../board/legal-moves.js';
import { parseFen } from '../board/parse-fen.js';
import type { RulesOracle } from '../board/rules-oracle.js';
import type { CoachSheet } from './build-coach-sheet.js';
import { captureClaims } from './capture-claims.js';
import { capitalize, moveSquares, note, vietnameseNumber, type CoachNote } from './coach-note.js';
import { captureNotes, LINE_PLIES } from './explain-capture-notes.js';
import { checkNotes, developmentNotes, discoveredCheckNotes, palaceNotes, pinNotes } from './explain-background-notes.js';
import { explainGoals } from './explain-goals.js';
import { lineToVietnamese, moveToVietnamese, PIECE_VI, pieceAt, pieceNamer, SIDE_VI, type PieceOnSquare } from './vietnamese-notation.js';

/** Other moves within this many centipawns of the best are offered as equal alternatives. */
export const EQUAL_CP = 30;

function inCheckNote(board: Board, coach: CoachSheet): CoachNote[] {
  const us = coach.sheet.sideToMove;
  const palace = coach.sheet.facts.find((f) => f.type === 'palaceSafety' && f.side === us);
  if (!palace || palace.type !== 'palaceSafety' || !palace.inCheck) return [];
  const general = findGeneral(board, us);
  const checkers = general === null ? [] : attackersOf(board, general, opponent(us)).map((s) => pieceAt(board, s).square);
  return [note('in_check', 'Bạn đang bị chiếu, phải chống chiếu trước.', [...(general === null ? [] : [pieceAt(board, general).square]), ...checkers])];
}

function evalNote(coach: CoachSheet): CoachNote {
  const { sheet } = coach;
  const us = sheet.sideToMove;
  let text = `Bạn cầm quân ${capitalize(SIDE_VI[us])}.`;
  const top = sheet.engine?.lines[0];
  if (top?.mate != null) {
    text += top.mate > 0 ? ` Bạn có đường chiếu bí trong ${top.mate} nước.` : ` Đối phương chiếu bí được trong ${-top.mate} nước dù bạn chống thế nào.`;
  } else if (top?.scoreCp != null) {
    const cp = top.scoreCp;
    const who = cp > 0 ? 'bạn' : 'đối phương';
    const size = Math.abs(cp);
    const verdict = size < 50 ? 'Thế cờ cân bằng' : size < 150 ? `${capitalize(who)} nhỉnh hơn một chút` : size < 400 ? `${capitalize(who)} ưu thế rõ` : `${capitalize(who)} ưu thế lớn`;
    text += ` ${verdict} (engine: ${cp >= 0 ? '+' : '-'}${vietnameseNumber(size / 100, 2)} cho bạn).`;
  }
  const diff = sheet.material[us] - sheet.material[opponent(us)];
  if (Math.abs(diff) >= 1) {
    text += ` Về quân, bạn ${diff > 0 ? 'hơn' : 'kém'} ${vietnameseNumber(Math.abs(diff))} điểm (xe 9, pháo 4,5, mã 4, sĩ và tượng 2, tốt 1, tốt qua sông 2).`;
  }
  return note('eval', text);
}

function bestMoveNotes(board: Board, coach: CoachSheet): CoachNote[] {
  const [top, ...rest] = coach.candidates;
  if (!top) return [];
  const e = top.effects;
  const after = applyMove(board, parseUciMove(top.move));
  const unanswered = captureClaims(coach.sheet).filter((c) => c.owner === 'theirs' && c.status === 'confirmed' && !e.rescues.includes(c.target.square));
  const rescued = e.rescues.map((s) => pieceAt(board, s));
  const targets = e.newTargets.map((s) => pieceAt(after, s));
  const freed = e.frees.map((f): PieceOnSquare => ({ square: f.square, side: coach.sheet.sideToMove, kind: f.kind }));
  const hanging = e.leavesHanging.map((s) => pieceAt(after, s));
  const threatened = unanswered.map((c) => c.target);
  const name = pieceNamer([...rescued, ...targets, ...freed, ...hanging, ...threatened]);

  const does = [
    ...(e.captures ? [`ăn ${PIECE_VI[e.captures].toLowerCase()}`] : []),
    ...(e.givesCheck ? ['chiếu tướng'] : []),
    ...rescued.map((p) => `cứu ${name(p)} khỏi bị ăn`),
    ...targets.map((p) => `uy hiếp ${name(p)}`),
    ...(e.develops ? [`đưa ${PIECE_VI[e.piece].toLowerCase()} ra trận`] : []),
    ...freed.map((p) => `mở đường cho ${name(p)}`),
  ];
  let text = `Nước tốt nhất: ${moveToVietnamese(board, top.move)}. `;
  text += does.length ? `Nước này ${does.join(', ')}.` : 'Nước này không ăn quân, không chiếu, không cứu quân nào.';
  if (threatened.length) text += ` Nước này không cứu ${[...new Set(threatened.map(name))].join(', ')}: engine tính rằng đi nước này vẫn có lợi hơn.`;
  if (hanging.length) text += ` Nó để ${hanging.map(name).join(', ')} bị nhắm, nhưng engine đã tính và vẫn chọn nước này.`;
  text += ` Biến chính: ${lineToVietnamese(board, top.pv.slice(0, LINE_PLIES))}.`;
  const squares = [...moveSquares(top.move), ...[...rescued, ...targets, ...freed, ...hanging, ...threatened].map((p) => p.square)];
  const notes = [note('best_move', text, squares)];

  if (top.goals) notes.push(explainGoals(top.goals));
  const equal = rest.filter((c) => c.lossCp <= EQUAL_CP);
  if (equal.length) {
    const moves = equal.map((c) => moveToVietnamese(board, c.move)).join(' hoặc ');
    notes.push(note('alternatives', `Đi ${moves} cũng gần tốt như vậy (kém dưới ${vietnameseNumber(EQUAL_CP / 100, 1)} tốt).`, equal.flatMap((c) => moveSquares(c.move))));
  }
  return notes;
}

/**
 * Notes for the side to move, in reading order: in check, evaluation and material, real threats, verified opportunities, best move with its effects, goals and equal alternatives, traps, captures that are not best, false alarms, pins, discovered checks, available checks, palace, undeveloped chariots. Without an engine only the static notes appear.
 */
export function explainPosition(coach: CoachSheet, oracle: RulesOracle): CoachNote[] {
  const board = parseFen(coach.sheet.fen);
  const us = coach.sheet.sideToMove;
  const captures = captureNotes(coach);
  return [
    ...inCheckNote(board, coach),
    evalNote(coach),
    ...captures.threats,
    ...captures.opportunities,
    ...bestMoveNotes(board, coach),
    ...captures.traps,
    ...captures.lesserCaptures,
    ...captures.falseAlarms,
    ...pinNotes(board, us, oracle),
    ...discoveredCheckNotes(board, us),
    ...checkNotes(board, us),
    ...palaceNotes(coach.sheet),
    ...developmentNotes(board, us),
  ];
}
