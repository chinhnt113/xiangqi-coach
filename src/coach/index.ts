// Public API of the coaching layer. The app imports from here only.
//
// Typical use: buildCoachSheet for a position, then explainPosition for its notes; reviewMove after a player's move (Learn mode) and explainMoveReview for the text; reviewGame after a game, then explainMoveReview per move and explainGameReview for the summary and habits. Every note is { topic, text, squares }: Vietnamese text without square names, FEN or UCI, plus the UCI squares to highlight.

export { buildCoachSheet, candidatesOf, type CandidateMove, type CoachSheet, type CoachSheetOptions } from './build-coach-sheet.js';
export { captureClaims, type CaptureClaim } from './capture-claims.js';
export type { CoachNote } from './coach-note.js';
export { explainGoals } from './explain-goals.js';
export { explainPosition } from './explain-position.js';
export { explainGameReview, explainMoveReview, GRADE_VI, gradeLabel, HABITS, isMissedChance, MISSED_CHANCE_VI } from './explain-review.js';
export { reviewGame, START_FEN, type GameMoveReview, type GameReview, type GameReviewOptions, type Habit } from './game-review.js';
export { moveEffects, type MoveEffects } from './move-effects.js';
export { reviewMove, type MoveGrade, type MoveReview, type ReasonKind, type ReviewOptions, type ReviewReason } from './move-review.js';
export { pvGoals, type PvGoals } from './pv-goals.js';
export { lineToVietnamese, moveToVietnamese, type PieceOnSquare } from './vietnamese-notation.js';
