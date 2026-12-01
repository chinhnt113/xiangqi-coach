// The note every coach explainer returns, and the number and score helpers the explainers share.

import type { EngineLine } from '../engine/uci-engine.js';

/**
 * One piece of coaching text. `topic` is a stable machine name ("threat", "best_move", "ignored_threat", ...); `text` is Vietnamese and never contains square names, FEN or UCI; `squares` are the UCI squares the board should highlight while the note is shown.
 */
export interface CoachNote {
  readonly topic: string;
  readonly text: string;
  readonly squares: readonly string[];
}

export function note(topic: string, text: string, squares: Iterable<string> = []): CoachNote {
  return { topic, text, squares: [...new Set(squares)] };
}

/** From and to squares of a UCI move. */
export function moveSquares(uci: string): string[] {
  return [uci.slice(0, 2), uci.slice(2, 4)];
}

/** Mates map to ±(MATE_VALUE - moves), so they compare with centipawn scores and shorter mates rank higher. Same scale as the engine verdicts. */
export const MATE_VALUE = 100_000;
/** A centipawn difference this large involves a mate score and is not a pawn count. */
export const DECISIVE_CP = 20_000;

/** Side-to-move score of a line as one comparable number. A missing line means no legal move, a loss in xiangqi. */
export function scoreValue(line: Pick<EngineLine, 'scoreCp' | 'mate'> | undefined): number {
  if (!line) return -MATE_VALUE;
  if (line.mate !== null) return line.mate > 0 ? MATE_VALUE - line.mate : -MATE_VALUE - line.mate;
  return line.scoreCp ?? 0;
}

/** Expected score from WDL per mille: win 1, draw 0.5, loss 0. */
export function expectedScore(wdl: readonly [number, number, number]): number {
  return (wdl[0] + wdl[1] / 2) / 1000;
}

/** A number with a Vietnamese decimal comma: 4.5 -> "4,5". */
export function vietnameseNumber(value: number, digits?: number): string {
  return (digits === undefined ? String(value) : value.toFixed(digits)).replace('.', ',');
}

/** "khoảng 1,2 tốt" for a centipawn amount, or null when the amount involves a mate score. */
export function pawnsAbout(cp: number): string | null {
  return Math.abs(cp) >= DECISIVE_CP ? null : `khoảng ${vietnameseNumber(Math.abs(cp) / 100, 1)} tốt`;
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
