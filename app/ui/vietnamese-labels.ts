// Vietnamese labels for game results, end reasons, sides, modes and dates.

import type { Side } from '../../src/board/board-types.js';
import type { GameEndReason, GameResult } from '../../src/game/game-status.js';
import type { GameMode } from '../storage/storage-schema.js';

export const SIDE_LABEL: Readonly<Record<Side, string>> = { red: 'Đỏ', black: 'Đen' };
export const MODE_LABEL: Readonly<Record<GameMode, string>> = { learn: 'Học', rated: 'Thi đấu' };

export const REASON_LABEL: Readonly<Record<GameEndReason, string>> = {
  checkmate: 'chiếu bí',
  no_legal_moves: 'hết nước đi',
  perpetual_check: 'chiếu mãi bị xử thua',
  repetition: 'lặp lại thế cờ ba lần',
  sixty_move_rule: '60 nước không ăn quân',
  resignation: 'đầu hàng',
};

export type Outcome = 'win' | 'loss' | 'draw';

export function outcomeFor(result: Exclude<GameResult, 'ongoing'>, side: Side): Outcome {
  if (result === 'draw') return 'draw';
  return (result === 'red_wins') === (side === 'red') ? 'win' : 'loss';
}

export const OUTCOME_LABEL: Readonly<Record<Outcome, string>> = { win: 'Bạn thắng', loss: 'Bạn thua', draw: 'Hòa' };

/** Score for Glicko-2: 1 win, 0.5 draw, 0 loss. */
export function outcomeScore(outcome: Outcome): 0 | 0.5 | 1 {
  return outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0;
}

/** "Bạn thắng: chiếu bí" with who did it when it matters. */
export function resultSentence(result: Exclude<GameResult, 'ongoing'>, reason: GameEndReason, side: Side): string {
  const outcome = outcomeFor(result, side);
  if (reason === 'resignation') return outcome === 'win' ? 'Bạn thắng: máy đầu hàng.' : 'Bạn thua: bạn đã đầu hàng.';
  if (reason === 'checkmate') return outcome === 'win' ? 'Bạn thắng: bạn chiếu bí máy.' : 'Bạn thua: máy chiếu bí bạn.';
  return `${OUTCOME_LABEL[outcome]}: ${REASON_LABEL[reason]}.`;
}

const DATE_FORMAT = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

export function formatDate(iso: string): string {
  return DATE_FORMAT.format(new Date(iso));
}

/** Signed rating change, "+12" or "−8". */
export function signedDelta(delta: number): string {
  const rounded = Math.round(delta);
  return rounded > 0 ? `+${rounded}` : rounded < 0 ? `−${-rounded}` : '±0';
}
