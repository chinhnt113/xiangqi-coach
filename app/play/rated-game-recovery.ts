// A Rated game counts for rating even when the page is reloaded or closed mid-game. Once the player has moved, play-session.ts writes a marker for the game after every move (RatedGameInProgress, one per game id, so two tabs never overwrite each other) and holds a Web Lock named after the game while it runs. At start-up the app asks for the lock of every marker: it is granted once no live page plays the game (a reloaded page releases it as it unloads), and the game is then recorded as the player's resignation, or with its real result when the last move already ended it. A banner over the first page says so.
//
// The lock keeps a second tab of the app from recording a game that the first tab is still playing: that request waits until the first tab ends the game, which removes the marker. Browsers without Web Locks skip that check; saving is idempotent anyway (rating-writes.ts), so a game is never rated twice.

import { botLevel } from '../../src/bot/bot-levels.js';
import { createGame, playMoves, resign } from '../../src/game/game-record.js';
import { updateFromBotGame } from '../../src/rating/glicko2.js';
import { ratedGamesInProgress, settleRatedGameInProgress } from '../storage/database.js';
import type { RateGame } from '../storage/rating-writes.js';
import type { RatedGameInProgress, StoredGame } from '../storage/storage-schema.js';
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

/** The rating update of a finished Rated game against the bot, from the rating stored when it is saved. */
export function rateBotGame(game: Pick<StoredGame, 'level' | 'side' | 'result'>): RateGame {
  return (before) => updateFromBotGame(before, botLevel(game.level), outcomeScore(outcomeFor(game.result, game.side)));
}

/** The finished game for a marker: the game replayed, resigned by the player unless its last move ended it. The rating change is added when it is saved. */
export function abandonedGame(marker: RatedGameInProgress, now = new Date()): StoredGame {
  let record = playMoves(createGame(), marker.moves);
  if (record.status.result === 'ongoing') record = resign(record, marker.side);
  const { result, reason } = record.status;
  if (result === 'ongoing' || reason === null) throw new Error('A resigned game is over'); // unreachable: resign ends the game
  return { id: marker.id, date: now.toISOString(), side: marker.side, level: marker.level, mode: 'rated', moves: marker.moves, result, reason };
}

/** How long start-up waits for the locks of a reloaded page to be released before the first page renders. */
const START_WAIT_MS = 1500;

const noticeListeners = new Set<(text: string) => void>();

/** Calls `listener` with a Vietnamese sentence each time a Rated game left in progress is recorded. main.ts shows it as a banner over whatever page is open. */
export function onRecoveryNotice(listener: (text: string) => void): () => void {
  noticeListeners.add(listener);
  return () => void noticeListeners.delete(listener);
}

function noticeFor(game: StoredGame): string {
  const change = game.ratingChange;
  const points = change ? ` Điểm: ${Math.round(change.before)} → ${Math.round(change.after)} (${signedDelta(change.after - change.before)}).` : '';
  return game.reason === 'resignation'
    ? `Ván Thi đấu lần trước bị bỏ dở khi trang đóng lại nên được tính là bạn đầu hàng.${points}`
    : `Ván Thi đấu lần trước đã được lưu. ${resultSentence(game.result, game.reason, game.side)}${points}`;
}

/**
 * Records every Rated game left in progress by a page that is gone, each once its lock is free. Run once at start-up, before the first page reads the rating. Resolves when they are recorded, or after a short wait while another live tab still plays one (that game is recorded when the tab lets go of it, if its marker is still there).
 */
export async function recoverRatedGames(): Promise<void> {
  const ids = await ratedGamesInProgress();
  const recorded = ids.map((id) =>
    whenLockFree(id, () =>
      settleRatedGameInProgress(id, (marker) => {
        const game = abandonedGame(marker);
        return { game, rate: rateBotGame(game) };
      }),
    ).then(
      (game) => {
        if (game) for (const listener of noticeListeners) listener(noticeFor(game));
      },
      (error: unknown) => console.error('Recording a Rated game left in progress failed', error),
    ),
  );
  await Promise.race([Promise.all(recorded), new Promise((resolve) => setTimeout(resolve, START_WAIT_MS))]);
}
