// Measured durations, kept on window.xqTimings so the headless check (and anyone with DevTools) can read them.

export interface Timings {
  engineLoadMs: number | null;
  /** Wall time of each bot move, engine search included. */
  botMoveMs: number[];
  /** Learn mode: wall time of the coach sheet built while the player thinks (the bulk of a move review's searches). */
  coachPrefetchMs: number[];
  /** Learn mode: wall time from the player's move to the feedback, after the prefetch. */
  learnReviewMs: number[];
  /** Wall time of each game review and its number of reviewed moves. */
  gameReviews: { moves: number; ms: number }[];
}

export const timings: Timings = { engineLoadMs: null, botMoveMs: [], coachPrefetchMs: [], learnReviewMs: [], gameReviews: [] };

declare global {
  interface Window {
    xqTimings?: Timings;
  }
}

if (typeof window !== 'undefined') window.xqTimings = timings;
