// A Rated game counts for rating even when the page is reloaded or closed mid-game. Once the player has moved, play-session.ts writes a marker after every move (RatedGameInProgress) and holds a Web Lock named after the game while it runs. At start-up the app asks for that lock: it is granted once no live page plays the game (a reloaded page releases it as it unloads), and the game is then recorded as the player's resignation, or with its real result when the last move already ended it. The home page says so once.
//
// The lock keeps a second tab of the app from recording a game that the first tab is still playing: that request waits until the first tab ends the game, which removes the marker. Browsers without Web Locks skip that check.

import { botLevel } from '../../src/bot/bot-levels.js';
import { createGame, playMoves, resign } from '../../src/game/game-record.js';
import { updateFromBotGame, type GlickoRating } from '../../src/rating/glicko2.js';
import { ratedGameInProgressId, settleRatedGameInProgress } from '../storage/database.js';
import type { RatedGameInProgress, RatingEntry, StoredGame } from '../storage/storage-schema.js';
import { outcomeFor, outcomeScore, resultSentence, signedDelta } from '../ui/vietnamese-labels.js';

const lockName = (gameId: string): string => `xiangqi-coach-rated-game-${gameId}`;

/** Holds the game's lock until `release` is called. `ready` resolves once the lock is held, at once without Web Locks. */
export function holdRatedGameLock(gameId: string): { readonly ready: Promise<void>; readonly release: () => void } {
  if (!('locks' in navigator)) return { ready: Promise.resolve(), release: () => undefined };
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  const ready = new Promise<void>((held) => {
    navigator.locks
      .request(lockName(gameId), () => {
        held();
        return released;
      })
      .catch((error: unknown) => {
        console.error('Rated game lock failed', error);
        held();
      });
  });
  return { ready, release: () => release() };
}

/** Runs `work` once the game's lock is free (at once without Web Locks), holding the lock meanwhile. */
function whenLockFree<T>(gameId: string, work: () => Promise<T>): Promise<T> {
  return 'locks' in navigator ? navigator.locks.request(lockName(gameId), work) : work();
}

/** The finished game and rating entry for a marker: the game replayed, resigned by the player unless its last move ended it. */
export function abandonedGameRecord(marker: RatedGameInProgress, before: GlickoRating, now = new Date()): { game: StoredGame; entry: RatingEntry } {
  let record = playMoves(createGame(), marker.moves);
  if (record.status.result === 'ongoing') record = resign(record, marker.side);
  const { result, reason } = record.status;
  if (result === 'ongoing' || reason === null) throw new Error('A resigned game is over'); // unreachable: resign ends the game
  const after = updateFromBotGame(before, botLevel(marker.level), outcomeScore(outcomeFor(result, marker.side)));
  const date = now.toISOString();
  return {
    game: { id: marker.id, date, side: marker.side, level: marker.level, mode: 'rated', moves: marker.moves, result, reason, ratingChange: { before: before.rating, after: after.rating } },
    entry: { date, source: 'game', ref: marker.id, before, after },
  };
}

let notice: string | null = null;

/** How long start-up waits for the lock of a reloaded page to be released before the first page renders. */
const START_WAIT_MS = 1500;

/**
 * Records a Rated game left in progress by a page that is gone. Run once at start-up, before the first page reads the rating. Resolves when the game is recorded, or after a short wait while another live tab still plays it (the recording then happens when that tab lets go of the game, if the marker is still there).
 */
export async function recoverRatedGame(): Promise<void> {
  const id = await ratedGameInProgressId();
  if (id === null) return;
  const recorded = whenLockFree(id, () => settleRatedGameInProgress(id, (marker, before) => abandonedGameRecord(marker, before))).then(
    (game) => game && setNotice(game),
    (error: unknown) => console.error('Recording the Rated game left in progress failed', error),
  );
  await Promise.race([recorded, new Promise((resolve) => setTimeout(resolve, START_WAIT_MS))]);
}

function setNotice(game: StoredGame): void {
  const change = game.ratingChange;
  const points = change ? ` Điểm: ${Math.round(change.before)} → ${Math.round(change.after)} (${signedDelta(change.after - change.before)}).` : '';
  notice =
    game.reason === 'resignation'
      ? `Ván Thi đấu lần trước bị bỏ dở khi trang đóng lại nên được tính là bạn đầu hàng.${points}`
      : `Ván Thi đấu lần trước đã được lưu. ${resultSentence(game.result, game.reason, game.side)}${points}`;
}

/** The notice about a recovered game, once; null afterwards or when nothing was recovered. */
export function takeRecoveryNotice(): string | null {
  const text = notice;
  notice = null;
  return text;
}
