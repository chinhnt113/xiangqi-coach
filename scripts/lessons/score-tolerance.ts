// How close an accepted lesson move must score to the engine's best move.

export const CP_TOLERANCE = 50;
export const MATE_TOLERANCE = 1;

/** Score for the side that just moved: `mate` > 0 means it mates in that many moves, < 0 that it gets mated. */
export interface MoverScore {
  mate: number | null;
  cp: number | null;
}

/** Orders scores from the mover's point of view: faster mates first, then higher centipawns, then slower losses. */
export function scoreRank(score: MoverScore): number {
  if (score.mate !== null) return score.mate > 0 ? 1e6 - score.mate : -1e6 - score.mate;
  return score.cp ?? 0;
}

/** True when `score` is close enough to `reference`, the best score found in the position. */
export function withinTolerance(reference: MoverScore, score: MoverScore): boolean {
  if (reference.mate !== null && reference.mate > 0) return score.mate !== null && score.mate > 0 && score.mate <= reference.mate + MATE_TOLERANCE;
  if (score.mate !== null) return score.mate > 0 || (reference.mate !== null && score.mate <= reference.mate + MATE_TOLERANCE);
  if (reference.mate !== null) return true; // the reference loses by force and this move does not
  return (reference.cp ?? 0) - (score.cp ?? 0) <= CP_TOLERANCE;
}

export const formatScore = (s: MoverScore): string => (s.mate !== null ? `mate ${s.mate}` : `${s.cp} cp`);
