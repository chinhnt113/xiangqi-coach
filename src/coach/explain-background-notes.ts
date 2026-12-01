// Background notes for the side to move: pins, discovered checks, available checks, palace defenders and weak points, chariots still at home. They are static facts and make no material claim.

import { opponent, type Board, type Side } from '../board/board-types.js';
import type { RulesOracle } from '../board/rules-oracle.js';
import type { FactSheet, PalaceSafetyFact } from '../fact-sheet/fact-types.js';
import { chariotsAtHome, checkingMoves, discoveredChecks, restrictingPins, type LineBlock } from './coach-board-facts.js';
import { capitalize, moveSquares, note, type CoachNote } from './coach-note.js';
import { moveToVietnamese, pieceNamer } from './vietnamese-notation.js';

/** Checks listed by name in one note; the rest are counted. */
const CHECKS_LISTED = 4;

function pinText(pin: LineBlock): string {
  const name = pieceNamer([pin.blocker, pin.attacker]);
  const blocker = capitalize(name(pin.blocker));
  const attacker = name(pin.attacker);
  switch (pin.kind) {
    case 'line':
      return `${blocker} đang bị ghim: nếu nó rời chỗ, ${attacker} chiếu tướng.`;
    case 'horseLeg':
      return `${blocker} đang bị ghim: nó đang cản chân ${attacker}; nếu nó đi chỗ khác, mã chiếu tướng.`;
    case 'flyingGeneral':
      return `${blocker} đang bị ghim: nếu nó rời cột, hai tướng đối mặt, luật không cho phép.`;
  }
}

export function pinNotes(board: Board, us: Side, oracle: RulesOracle): CoachNote[] {
  const pins = [...restrictingPins(board, us, oracle), ...restrictingPins(board, opponent(us), oracle)];
  return pins.map((pin) => note('pin', pinText(pin), [pin.blocker.square, pin.attacker.square]));
}

export function discoveredCheckNotes(board: Board, us: Side): CoachNote[] {
  const notes: CoachNote[] = [];
  for (const side of [opponent(us), us]) {
    for (const block of discoveredChecks(board, side)) {
      const name = pieceNamer([block.blocker, block.attacker]);
      const text = side === us
        ? `Bạn có sẵn nước chiếu mở: dời ${name(block.blocker)} thì ${name(block.attacker)} chiếu tướng.`
        : `Cẩn thận: đối phương có sẵn nước chiếu mở. Nếu ${name(block.blocker)} rời chỗ, ${name(block.attacker)} chiếu tướng bạn.`;
      notes.push(note('discovered_check', text, [block.blocker.square, block.attacker.square]));
    }
  }
  return notes;
}

/** Checks each side could give now; the opponent's as if the side to move passed. */
export function checkNotes(board: Board, us: Side): CoachNote[] {
  const notes: CoachNote[] = [];
  const listed = (side: Side, moves: readonly string[]) => {
    const shown = moves.slice(0, CHECKS_LISTED);
    const flipped = board.sideToMove === side ? board : { ...board, sideToMove: side };
    const names = shown.map((m) => moveToVietnamese(flipped, m)).join(', ');
    return { text: moves.length > CHECKS_LISTED ? `${names} và ${moves.length - CHECKS_LISTED} nước khác` : names, squares: shown.flatMap(moveSquares) };
  };
  const ours = checkingMoves(board, us);
  if (ours.length) {
    const { text, squares } = listed(us, ours);
    notes.push(note('checks', `Các nước chiếu bạn đang có: ${text}. Trước mỗi nước, hãy xem hết các nước chiếu.`, squares));
  }
  const theirs = checkingMoves(board, opponent(us));
  if (theirs.length) {
    const { text, squares } = listed(opponent(us), theirs);
    notes.push(note('checks', `Đối phương đang có thể chiếu: ${text}.`, squares));
  }
  return notes;
}

export function palaceNotes(sheet: FactSheet): CoachNote[] {
  const us = sheet.sideToMove;
  const palaces = sheet.facts.filter((f): f is PalaceSafetyFact => f.type === 'palaceSafety');
  const notes: CoachNote[] = [];
  for (const side of [us, opponent(us)]) {
    const palace = palaces.find((p) => p.side === side);
    if (!palace) continue;
    const owner = side === us ? 'bạn' : 'đối phương';
    if (palace.advisors < 2 || palace.elephants < 2) {
      notes.push(note('palace', `Cung ${owner} còn ${palace.advisors} sĩ và ${palace.elephants} tượng.`));
    }
    const weak = palace.weakPoints.length;
    if (weak) {
      const enemy = side === us ? 'đối phương' : 'bạn';
      notes.push(note('palace', `Cung ${owner} có ${weak === 1 ? 'một' : weak} điểm yếu: ô bị quân ${enemy} nhắm vào nhiều hơn số quân giữ.`, palace.weakPoints));
    }
  }
  return notes;
}

export function developmentNotes(board: Board, us: Side): CoachNote[] {
  const idle = chariotsAtHome(board, us);
  if (!idle.length) return [];
  const who = idle.length === 2 ? 'Cả hai xe' : 'Một xe';
  return [note('development', `${who} của bạn chưa ra. Xe là quân mạnh nhất, nên đưa ra sớm.`, idle.map((c) => c.square))];
}
