// Vietnamese notes for reviewed moves and a whole game. Each mistake gets its engine-checked reason and the question a player should ask before moving, so the review trains a habit instead of handing over one better move.

import { parseFen } from '../board/parse-fen.js';
import type { GameEndReason } from '../game/game-status.js';
import { claimSquares } from './capture-claims.js';
import type { CandidateMove } from './build-coach-sheet.js';
import { moveSquares, note, pawnsAbout, scoreValue, vietnameseNumber, type CoachNote } from './coach-note.js';
import { attackerPhrase, LINE_PLIES, targetName, WHY } from './explain-capture-notes.js';
import { explainGoals, goalClauses } from './explain-goals.js';
import type { GameReview } from './game-review.js';
import type { MoveGrade, MoveReview, ReasonKind, ReviewReason } from './move-review.js';
import { lineToVietnamese, moveToVietnamese, SIDE_VI } from './vietnamese-notation.js';

export const GRADE_VI: Readonly<Record<MoveGrade, string>> = {
  best: 'Nước tốt nhất',
  good: 'Nước tốt',
  inaccuracy: 'Chưa chính xác',
  mistake: 'Sai lầm',
  blunder: 'Sai lầm lớn',
};

/** Label for a mistake or blunder whose only fault is a chance not taken. */
export const MISSED_CHANCE_VI = 'Bỏ lỡ cơ hội';
/** Reasons that only say a better move existed: the played move itself gave nothing away. */
const MISSED_ONLY: ReadonlySet<ReasonKind> = new Set(['missed_capture', 'missed_mate']);
/** Lowest engine score, for the mover, at which the played move still holds the position (about half a pawn down). */
export const STILL_HOLDS_CP = -50;

type MissedChanceInput = Pick<MoveReview, 'grade' | 'reasons'> & { readonly played: Pick<CandidateMove, 'scoreCp' | 'mate'> };

/**
 * A mistake or blunder by score whose reasons are only a missed capture or mate, while the played move still holds the position. The grade stays (the game summary and habits count it), but the coach tells it as a missed chance: calling a sound developing move that skipped a free pawn a "big blunder" reads as if the move itself lost something.
 */
export function isMissedChance(review: MissedChanceInput): boolean {
  return (
    (review.grade === 'mistake' || review.grade === 'blunder') &&
    review.reasons.length > 0 &&
    review.reasons.every((r) => MISSED_ONLY.has(r.kind)) &&
    scoreValue(review.played) >= STILL_HOLDS_CP
  );
}

/** The grade as the coach says it: GRADE_VI, or MISSED_CHANCE_VI for a missed chance. */
export function gradeLabel(review: MissedChanceInput): string {
  return isMissedChance(review) ? MISSED_CHANCE_VI : GRADE_VI[review.grade];
}

/** Each reason as a habit: its Vietnamese name and the question that would have caught it. */
export const HABITS: Readonly<Record<ReasonKind, { readonly name: string; readonly question: string }>> = {
  allows_mate: { name: 'đi vào thế bị chiếu bí', question: 'Sau nước này, đối phương có nước chiếu nào nguy hiểm không?' },
  missed_mate: { name: 'bỏ lỡ chiếu bí', question: 'Mình có nước chiếu nào không, và chiếu xong tướng đối phương còn đường thoát không?' },
  ignored_threat: { name: 'bỏ qua mối đe dọa', question: 'Đối phương đang dọa ăn quân nào của mình?' },
  missed_capture: { name: 'bỏ lỡ quân ăn được', question: 'Quân nào của đối phương đang không được bảo vệ?' },
  fell_into_trap: { name: 'ăn quân mắc bẫy', question: 'Ăn xong thì đối phương đáp lại thế nào?' },
  loses_material: { name: 'để mất quân sau nước đi', question: 'Đi nước này xong, quân nào của mình bị bắt?' },
  ends_game: { name: 'kết thúc ván khi còn đánh tiếp được', question: 'Nước này có lặp lại thế cờ, chiếu mãi hay đủ 60 nước không ăn quân không?' },
  positional: { name: 'nước đi thiếu mục đích', question: 'Nước này làm quân nào của mình hoạt động tốt hơn?' },
};

/** Why a move that ended the game was bad, per end reason. Only a draw or a loss reaches here; the mover cannot lose by mate or resignation with their own move. */
const ENDS_GAME_TEXT: Readonly<Record<GameEndReason, string>> = {
  repetition: 'Nước này lặp lại thế cờ lần thứ ba nên ván hòa, trong khi bạn còn đánh tiếp được tốt hơn.',
  perpetual_check: 'Nước này là lần chiếu mãi thứ ba: theo luật, bên chiếu mãi bị xử thua.',
  sixty_move_rule: 'Nước này đủ 60 nước không ăn quân nên ván hòa, trong khi bạn còn đánh tiếp được tốt hơn.',
  checkmate: 'Nước này kết thúc ván cờ.',
  no_legal_moves: 'Nước này kết thúc ván cờ.',
  resignation: 'Nước này kết thúc ván cờ.',
};

function reasonNote(review: MoveReview, reason: ReviewReason): CoachNote {
  const board = parseFen(review.fen);
  const line = (moves: readonly string[]) => lineToVietnamese(board, moves);
  switch (reason.kind) {
    case 'allows_mate':
      return note(reason.kind, `Nước này để đối phương chiếu bí trong ${reason.moves} nước: ${line(reason.line)}.`, moveSquares(review.move));
    case 'missed_mate':
      return note(reason.kind, `Bạn bỏ lỡ đường chiếu bí trong ${reason.moves} nước: ${line(reason.line)}.`, moveSquares(review.best.move));
    case 'fell_into_trap':
      return note(reason.kind, `Đây là cạm bẫy: ăn ${targetName(reason.claim)} trông được lợi, nhưng engine đáp: ${line(reason.line.slice(0, LINE_PLIES))}.`, claimSquares(reason.claim));
    case 'ignored_threat':
      return note(reason.kind, `Bạn bỏ qua mối đe dọa: ${targetName(reason.claim)} đang bị ${attackerPhrase(reason.claim)} nhắm, mà nước này không cứu nó.`, claimSquares(reason.claim));
    case 'missed_capture': {
      const why = reason.claim.why ? `, vì ${WHY[reason.claim.why]}` : '';
      return note(reason.kind, `Bạn bỏ lỡ: ${attackerPhrase(reason.claim)} ăn được ${targetName(reason.claim)} bằng ${moveToVietnamese(board, reason.claim.move)}${why}. Engine đã xác nhận nước ăn này tốt.`, claimSquares(reason.claim));
    }
    case 'loses_material':
      return note(reason.kind, `Sau nước này, biến của engine là ${line(reason.line)}: bạn mất ${vietnameseNumber(reason.amount)} điểm quân.`, moveSquares(review.move));
    case 'ends_game':
      return note(reason.kind, ENDS_GAME_TEXT[reason.reason], moveSquares(review.move));
    case 'positional': {
      // A goals sentence that measured nothing teaches nothing here; leave it out.
      const said = (goals: MoveReview['best']['goals'], who: string): string => {
        if (!goals) return '';
        const { gains, costs } = goalClauses(goals);
        return gains.length || costs.length ? ` ${who}: ${explainGoals(goals).text}` : '';
      };
      const text = `Không mất quân ngay. Biến của engine sau nước này: ${line(review.played.pv.slice(0, LINE_PLIES))}.${said(review.best.goals, 'Với nước tốt nhất')}${said(review.played.goals, 'Với nước của bạn')}`;
      return note(reason.kind, text, [...moveSquares(review.move), ...moveSquares(review.best.move)]);
    }
  }
}

/** "Nước 5 (đen)". */
export function moveLabel(review: Pick<MoveReview, 'moveNumber' | 'side'>): string {
  return `Nước ${review.moveNumber} (${SIDE_VI[review.side]})`;
}

/**
 * Notes for one reviewed move: the grade with the better move and the loss (topic "grade"), one note per reason (topic = reason kind), and the question to ask next time (topic "question"). A best move gets the grade note only.
 */
export function explainMoveReview(review: MoveReview): CoachNote[] {
  const board = parseFen(review.fen);
  const label = review.grade === 'best' && review.move !== review.best.move ? 'Ngang nước tốt nhất' : gradeLabel(review);
  let text = `${moveLabel(review)}: ${moveToVietnamese(board, review.move)}. ${label}.`;
  if (review.grade === 'best') return [note('grade', text, moveSquares(review.move))];
  const loss = pawnsAbout(review.lossCp);
  const better = moveToVietnamese(board, review.best.move);
  if (isMissedChance(review)) {
    // The engine's line after the played move answers "what about my plan?": it shows how the opponent meets it.
    const after = review.played.pv.length ? ` Biến của engine sau nước của bạn: ${lineToVietnamese(board, review.played.pv.slice(0, LINE_PLIES))}.` : '';
    text += ` Nước của bạn không làm hỏng thế cờ, nhưng ${better} ${loss ? `được hơn ${loss}` : 'quyết định được ván cờ'}.${after}`;
  } else {
    text += ` Nước tốt nhất là ${better}; nước của bạn ${loss ? `kém ${loss}` : 'đánh mất một khoảng quyết định ván cờ'}.`;
  }
  const notes = [note('grade', text, [...moveSquares(review.move), ...moveSquares(review.best.move)])];
  if (!review.reasons.length) return notes;
  notes.push(...review.reasons.map((reason) => reasonNote(review, reason)));
  const questions = [...new Set(review.reasons.map((r) => HABITS[r.kind].question))];
  notes.push(note('question', `Lần sau, trước khi đi hãy hỏi: ${questions.join(' ')}`));
  return notes;
}

/** Habits shown in a game summary. */
export const HABITS_SHOWN = 3;

/** The game summary (topic "summary") and the most frequent habits with the question to practise (topic "habit"). Per-move notes come from explainMoveReview. */
export function explainGameReview(game: GameReview): CoachNote[] {
  const g = game.grades;
  // Missed chances are told apart per move, so the summary counts them apart too.
  const missed = game.reviews.filter(isMissedChance);
  const missedOf = (grade: MoveGrade) => missed.filter((r) => r.grade === grade).length;
  const chances = missed.length ? `, ${missed.length} lần bỏ lỡ cơ hội` : '';
  const notes = [note('summary', `Tổng kết: ${g.best} nước tốt nhất, ${g.good} nước tốt, ${g.inaccuracy} nước chưa chính xác, ${g.mistake - missedOf('mistake')} sai lầm, ${g.blunder - missedOf('blunder')} sai lầm lớn${chances}.`)];
  for (const habit of game.habits.slice(0, HABITS_SHOWN)) {
    const { name, question } = HABITS[habit.kind];
    notes.push(note('habit', `Thói quen cần sửa: ${name} (${habit.plies.length} lần, ở nước ${habit.moveNumbers.join(', ')}). Câu hỏi cần tập: ${question}`));
  }
  return notes;
}
