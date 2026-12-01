// The goals sentence (topic "plan") for a move's main line, gains first, then what it costs. When none of the measured facts move, it says so plainly instead of inventing a purpose.

import type { LineBlock } from './coach-board-facts.js';
import { note, vietnameseNumber, type CoachNote } from './coach-note.js';
import type { LineCapture, PvGoals } from './pv-goals.js';
import { PIECE_VI, pieceNamer, type PieceOnSquare } from './vietnamese-notation.js';

/** Control changes smaller than this many squares are not worth a sentence. */
export const CONTROL_MIN = 4;

export interface GoalClauses {
  readonly gains: readonly string[];
  readonly costs: readonly string[];
  readonly squares: readonly string[];
}

const kinds = (list: readonly LineCapture[]): string => list.map((c) => PIECE_VI[c.kind].toLowerCase()).join(', ');
const count = (n: number): string => (n === 1 ? 'một' : String(n));

/** The gain and cost clauses of `goals`, with the squares they mention. Empty lists mean nothing measured changed. */
export function goalClauses(goals: PvGoals): GoalClauses {
  const us = goals.side;
  const mentions: PieceOnSquare[] = [
    ...goals.newPinsOnOpponent.flatMap((b) => [b.blocker, b.attacker]),
    ...goals.newDiscoveredChecks.flatMap((b) => [b.blocker, b.attacker]),
    ...goals.releasedPinsOnUs.map((b) => b.blocker),
    ...goals.newTargetsAtEnd,
    ...goals.newPinsOnUs.map((b) => b.blocker),
  ];
  const name = pieceNamer(mentions);
  const gains: string[] = [];
  const costs: string[] = [];
  const ours = goals.captures.filter((c) => c.by === us);
  const theirs = goals.captures.filter((c) => c.by !== us);
  const points = vietnameseNumber(Math.abs(goals.materialGain));

  if (goals.materialGain >= 1) gains.push(`bạn lời ${points} điểm quân (ăn ${kinds(ours)}${theirs.length ? `, mất ${kinds(theirs)}` : ''})`);
  else if (goals.materialGain <= -1) costs.push(`bạn bỏ ra ${points} điểm quân (mất ${kinds(theirs)}${ours.length ? `, ăn ${kinds(ours)}` : ''}) để lấy thế cờ`);
  else if (ours.length) gains.push(`hai bên đổi quân (bạn ăn ${kinds(ours)}, mất ${kinds(theirs)})`);

  if (goals.checksGiven.length) gains.push(`chiếu tướng ${goals.checksGiven.length} lần`);
  for (const b of goals.newPinsOnOpponent) gains.push(`ghim ${name(b.blocker)} vào tướng`);
  for (const b of goals.newDiscoveredChecks) gains.push(`chuẩn bị nước chiếu mở: dời ${name(b.blocker)} thì ${name(b.attacker)} chiếu tướng`);
  const palace = goals.opponentPalace;
  if (palace.newWeakPoints.length) gains.push(`tạo ${count(palace.newWeakPoints.length)} điểm yếu mới trong cung đối phương`);
  if (palace.attackers.after > palace.attackers.before) gains.push(`có thêm ${palace.attackers.after - palace.attackers.before} quân nhắm vào cung đối phương`);
  if (goals.chariotsDeveloped > 0) gains.push(goals.chariotsDeveloped === 2 ? 'đưa cả hai xe ra trận' : 'đưa một xe ra trận');
  if (goals.chariotsInEnemyHalf.after > goals.chariotsInEnemyHalf.before) gains.push('đưa xe sang sân đối phương');
  const crossed = goals.crossedSoldiers.after - goals.crossedSoldiers.before;
  if (crossed > 0) gains.push(`đưa ${count(crossed)} tốt qua sông`);
  const control = goals.controlOfEnemyHalf;
  if (control.after - control.before >= CONTROL_MIN) gains.push(`kiểm soát nhiều ô hơn bên sân đối phương (từ ${control.before} lên ${control.after} ô)`);
  // A fall in the opponent's control is a gain; a rise is not a cost, because it comes from the opponent developing along the line, which the move did not cause.
  const theirControl = goals.opponentControlOfOurHalf;
  if (theirControl.before - theirControl.after >= CONTROL_MIN) gains.push(`thu hẹp chỗ hoạt động của đối phương (họ kiểm soát ${theirControl.before} ô bên sân bạn, còn ${theirControl.after})`);
  for (const b of goals.releasedPinsOnUs) gains.push(`gỡ ghim cho ${name(b.blocker)}`);
  if (goals.newTargetsAtEnd.length) gains.push(`cuối biến, bạn đang nhắm ${goals.newTargetsAtEnd.map(name).join(', ')}`);
  for (const b of goals.newPinsOnUs) costs.push(`${name(b.blocker)} bị ghim`);

  const blockSquares = (list: readonly LineBlock[]) => list.flatMap((b) => [b.blocker.square, b.attacker.square]);
  const squares = [
    ...blockSquares(goals.newPinsOnOpponent),
    ...blockSquares(goals.newDiscoveredChecks),
    ...palace.newWeakPoints,
    ...goals.releasedPinsOnUs.map((b) => b.blocker.square),
    ...goals.newTargetsAtEnd.map((p) => p.square),
    ...goals.newPinsOnUs.map((b) => b.blocker.square),
  ];
  return { gains, costs, squares: [...new Set(squares)] };
}

/** One sentence on what the line achieves. Squares are where each mentioned piece stands when the fact holds (at the end of the line, or at the start for a released pin). */
export function explainGoals(goals: PvGoals): CoachNote {
  const { gains, costs, squares } = goalClauses(goals);
  const span = `Trong biến chính (${goals.plies} nước tiếp theo, tính cả hai bên)`;
  if (!gains.length && !costs.length) {
    return note('plan', `${span}, các yếu tố mình đo được (quân, chiếu, ghim, cung, xe, tốt qua sông, kiểm soát ô) không thay đổi rõ. Mục đích của nước này nằm ngoài những gì app đo được.`);
  }
  if (!gains.length) return note('plan', `${span}, ${costs.join('; ')}.`, squares);
  return note('plan', `${span}, ${gains.join('; ')}.${costs.length ? ` Đổi lại: ${costs.join('; ')}.` : ''}`, squares);
}
