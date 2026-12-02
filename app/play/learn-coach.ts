// Learn mode decisions: what the coach does after the player's move and before the next one. Pure functions over the coach API's results, so the rules are tested without a board or an engine.
//
// After a move: a mistake or blunder stops the game. The coach shows the grade and the habit question first, without the answer, and highlights squares that point at the problem without giving away the better move. The player then takes the move back, keeps it, or asks for the reasons. A smaller slip (inaccuracy) shows as a quiet note and the bot plays on. Good moves get a quiet grade.
// Before a move: when the opponent threatens to win material, the coach asks the threat question; the threat notes stay hidden until the player asks.

import { gradeLabel, HABITS, type CoachNote, type MoveReview } from '../../src/coach/index.js';

/**
 * Search settings for every Learn-mode analysis: the coach sheet prefetched while the player thinks and the review of the player's move share them, so the review reuses the prefetched searches (see CachedUciEngine).
 * Measured on an M4 desktop in headless Chrome over a 45-ply game: depth 10 with MultiPV 4 took 62 ms per coach sheet on average (max 210), depth 12 with MultiPV 5 took 208 ms (max 631) and tripled the game review time. The measured mid-range phone is about 2 to 3 times slower than the desktop, so depth 10 keeps the wait after a quick move well under a second there, and it still finds the 2-3 move tactics beginners miss. The game review page uses the same settings, so it reuses searches from the Learn game while the page stays open.
 */
export const LEARN_SEARCH = { depth: 10, multipv: 4 } as const;

export type MoveFeedback =
  | {
      readonly kind: 'stop';
      readonly grade: string;
      /** Habit questions to ask, without the answer. */
      readonly question: string;
      /** Squares that point at the problem but not at the better move. */
      readonly squares: readonly string[];
      /** The full explanation, shown on "Xem lý do". */
      readonly reasons: readonly CoachNote[];
    }
  | { readonly kind: 'quiet'; readonly text: string; readonly squares: readonly string[] };

/** Reason topics whose squares would reveal the better move; the question step does not highlight them. */
const REVEALING = new Set(['missed_mate', 'positional', 'grade', 'question']);

/** Feedback on the player's move. `notes` are explainMoveReview(review). */
export function moveFeedback(review: Pick<MoveReview, 'grade' | 'reasons' | 'move' | 'missedChance'>, notes: readonly CoachNote[]): MoveFeedback {
  const grade = gradeLabel(review);
  const questions = [...new Set(review.reasons.map((reason) => HABITS[reason.kind].question))];
  if (review.grade === 'mistake' || review.grade === 'blunder') {
    const pointers = notes.filter((n) => !REVEALING.has(n.topic)).flatMap((n) => n.squares);
    return {
      kind: 'stop',
      grade,
      question: questions.join(' ') || HABITS.positional.question,
      squares: pointers.length ? [...new Set(pointers)] : [review.move.slice(0, 2), review.move.slice(2, 4)],
      reasons: notes,
    };
  }
  if (review.grade === 'inaccuracy') {
    return { kind: 'quiet', text: questions.length ? `${grade}. Hỏi lại mình: ${questions.join(' ')}` : `${grade}.`, squares: [] };
  }
  return { kind: 'quiet', text: `${grade}.`, squares: [] };
}

export interface ThreatWarning {
  readonly question: string;
  /** The threat notes, revealed on request. */
  readonly notes: readonly CoachNote[];
}

/** A threat question when explainPosition's notes for the player's position contain a real threat; null otherwise. */
export function threatWarning(notes: readonly CoachNote[]): ThreatWarning | null {
  const threats = notes.filter((n) => n.topic === 'threat');
  return threats.length ? { question: HABITS.ignored_threat.question, notes: threats } : null;
}
