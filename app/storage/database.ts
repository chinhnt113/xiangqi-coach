// IndexedDB storage with a tiny promise wrapper and no dependencies.
//
// Stores: `meta` (key-value: 'rating', 'settings', and 'ratedGameInProgress:<game id>' per Rated game in progress), `ratingHistory` (auto-increment), `games` (keyPath 'id'), `puzzleAttempts` (keyPath 'id'), `lessonProgress` (keyPath 'lessonId'; added in version 2). Pages read and write through the functions below only.

import { DEFAULT_RATING, type GlickoRating } from '../../src/rating/glicko2.js';
import {
  DEFAULT_SETTINGS,
  makeBackup,
  validateRatedGameInProgress,
  validateRating,
  validateSettings,
  type Backup,
  type HabitCount,
  type LessonProgress,
  type PuzzleAttempt,
  type RatedGameInProgress,
  type RatingEntry,
  type Settings,
  type StoredGame,
} from './storage-schema.js';
import { finishedGameWrite, puzzleAttemptWrite, type RateGame } from './rating-writes.js';

const DB_NAME = 'xiangqi-coach';
const DB_VERSION = 2;
type StoreName = 'meta' | 'ratingHistory' | 'games' | 'puzzleAttempts' | 'lessonProgress';
const STORES: readonly StoreName[] = ['meta', 'ratingHistory', 'games', 'puzzleAttempts', 'lessonProgress'];

let opening: Promise<IDBDatabase> | null = null;
const blockedListeners = new Set<(blocked: boolean) => void>();

/**
 * Calls `listener` with true while opening the database waits for another tab of the app that holds an older version open, and with false once it opens. Returns the function that removes the listener.
 */
export function onStorageBlocked(listener: (blocked: boolean) => void): () => void {
  blockedListeners.add(listener);
  return () => void blockedListeners.delete(listener);
}

const setBlocked = (blocked: boolean): void => blockedListeners.forEach((listener) => listener(blocked));

function promised<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('ratingHistory')) db.createObjectStore('ratingHistory', { autoIncrement: true });
      if (!db.objectStoreNames.contains('games')) db.createObjectStore('games', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('puzzleAttempts')) db.createObjectStore('puzzleAttempts', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('lessonProgress')) db.createObjectStore('lessonProgress', { keyPath: 'lessonId' });
    };
    request.onsuccess = () => {
      setBlocked(false);
      const db = request.result;
      // A newer version opened in another tab: close so its upgrade is not blocked; the next call reopens.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      setBlocked(false);
      reject(request.error ?? new Error('Cannot open IndexedDB'));
    };
    // An older version is still open in another tab. The request stays pending and succeeds once that tab closes the database, so every call waits on this one request instead of failing.
    request.onblocked = () => setBlocked(true);
  }).catch((error: unknown) => {
    opening = null; // let the next call retry
    throw error;
  });
  return opening;
}

/** Runs `work` in one transaction and resolves with its result once the transaction commits. */
async function transaction<T>(stores: readonly StoreName[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T> | T): Promise<T> {
  const db = await openDatabase();
  const tx = db.transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
  const result = await work(tx);
  await done;
  return result;
}

function storedRating(stored: unknown): GlickoRating {
  try {
    return stored === undefined ? DEFAULT_RATING : validateRating(stored);
  } catch {
    return DEFAULT_RATING;
  }
}

export async function loadRating(): Promise<GlickoRating> {
  return storedRating(await transaction(['meta'], 'readonly', (tx) => promised(tx.objectStore('meta').get('rating'))));
}

export async function loadSettings(): Promise<Settings> {
  const stored = await transaction(['meta'], 'readonly', (tx) => promised(tx.objectStore('meta').get('settings')));
  try {
    return stored === undefined ? DEFAULT_SETTINGS : validateSettings(stored);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): Promise<void> {
  return transaction(['meta'], 'readwrite', (tx) => void tx.objectStore('meta').put(settings, 'settings'));
}

/** Key prefix of the Rated games in progress in `meta`, one entry per game id, so games in two tabs never overwrite each other. */
const IN_PROGRESS_PREFIX = 'ratedGameInProgress:';
const inProgressKey = (id: string): string => `${IN_PROGRESS_PREFIX}${id}`;

/** Writes a finished game inside `tx` (see finishedGameWrite) and clears its in-progress marker. Resolves with the stored game and whether this call recorded it. */
async function writeFinishedGame(tx: IDBTransaction, game: StoredGame, rate?: RateGame): Promise<{ game: StoredGame; recorded: boolean }> {
  const games = tx.objectStore('games');
  const meta = tx.objectStore('meta');
  const existing = (await promised(games.get(game.id))) as StoredGame | undefined;
  const before = storedRating(await promised(meta.get('rating')));
  meta.delete(inProgressKey(game.id));
  const write = finishedGameWrite(existing, game, before, rate);
  if (!write) return { game: existing ?? game, recorded: false };
  games.put(write.game);
  if (write.entry) {
    meta.put(write.entry.after, 'rating');
    tx.objectStore('ratingHistory').add(write.entry);
  }
  return { game: write.game, recorded: true };
}

/**
 * Saves a finished game and clears its in-progress marker, in one transaction. With `rate` (Rated games) the rating is read in the same transaction, updated and given a history entry, unless this game id is already stored with a rating change: then nothing is written again and the stored game is returned. Resolves with the stored game.
 */
export async function saveFinishedGame(game: StoredGame, rate?: RateGame): Promise<StoredGame> {
  return (await transaction(['games', 'meta', 'ratingHistory'], 'readwrite', (tx) => writeFinishedGame(tx, game, rate))).game;
}

/** Writes the marker of a Rated game in progress (see RatedGameInProgress). */
export function saveRatedGameInProgress(marker: RatedGameInProgress): Promise<void> {
  return transaction(['meta'], 'readwrite', (tx) => void tx.objectStore('meta').put(marker, inProgressKey(marker.id)));
}

/** Ids of the Rated games with an in-progress marker. */
export async function ratedGamesInProgress(): Promise<string[]> {
  const keys = await transaction(['meta'], 'readonly', (tx) => promised(tx.objectStore('meta').getAllKeys()));
  return keys.flatMap((key) => (typeof key === 'string' && key.startsWith(IN_PROGRESS_PREFIX) ? [key.slice(IN_PROGRESS_PREFIX.length)] : []));
}

/**
 * Records the Rated game `id` left in progress by a closed or reloaded page, in one transaction: `record` turns the validated marker into the finished game and its rating update, which is written as saveFinishedGame does. Resolves with the game, or null when the marker is gone, fails validation (it is dropped) or the game was already recorded.
 */
export function settleRatedGameInProgress(id: string, record: (marker: RatedGameInProgress) => { game: StoredGame; rate: RateGame }): Promise<StoredGame | null> {
  return transaction(['games', 'meta', 'ratingHistory'], 'readwrite', async (tx) => {
    const meta = tx.objectStore('meta');
    const stored: unknown = await promised(meta.get(inProgressKey(id)));
    if (stored === undefined) return null;
    let marker: RatedGameInProgress;
    try {
      marker = validateRatedGameInProgress(stored);
      if (marker.id !== id) throw new Error('marker id does not match its key');
    } catch (error) {
      console.error('Dropped an invalid Rated game marker', error);
      meta.delete(inProgressKey(id));
      return null;
    }
    const { game, rate } = record(marker);
    const written = await writeFinishedGame(tx, game, rate);
    return written.recorded ? written.game : null;
  });
}

/** Saves the computed review of a stored game, with the habit counts it gives. */
export async function saveGameReview(id: string, review: NonNullable<StoredGame['review']>, habits: readonly HabitCount[]): Promise<void> {
  await transaction(['games'], 'readwrite', async (tx) => {
    const store = tx.objectStore('games');
    const game = (await promised(store.get(id))) as StoredGame | undefined;
    if (game) store.put({ ...game, review, habits });
  });
}

export function loadGame(id: string): Promise<StoredGame | undefined> {
  return transaction(['games'], 'readonly', (tx) => promised(tx.objectStore('games').get(id) as IDBRequest<StoredGame | undefined>));
}

/** All games, newest first. */
export async function listGames(): Promise<StoredGame[]> {
  const games = await transaction(['games'], 'readonly', (tx) => promised(tx.objectStore('games').getAll() as IDBRequest<StoredGame[]>));
  return games.sort((a, b) => b.date.localeCompare(a.date));
}

export function listRatingHistory(): Promise<RatingEntry[]> {
  return transaction(['ratingHistory'], 'readonly', (tx) => promised(tx.objectStore('ratingHistory').getAll() as IDBRequest<RatingEntry[]>));
}

/**
 * Saves a puzzle try. The first try of a puzzle also updates the rating, read in the same transaction, and adds a 'puzzle' history entry (see puzzleAttemptWrite); a later save of the same try keeps its rating change. Resolves with the stored try.
 */
export function savePuzzleAttempt(attempt: PuzzleAttempt, puzzleRating: number): Promise<PuzzleAttempt> {
  return transaction(['puzzleAttempts', 'meta', 'ratingHistory'], 'readwrite', async (tx) => {
    const attempts = tx.objectStore('puzzleAttempts');
    const meta = tx.objectStore('meta');
    const all = (await promised(attempts.getAll())) as PuzzleAttempt[];
    const before = storedRating(await promised(meta.get('rating')));
    const write = puzzleAttemptWrite(all, attempt, before, puzzleRating);
    if (write.entry) {
      meta.put(write.entry.after, 'rating');
      tx.objectStore('ratingHistory').add(write.entry);
    }
    attempts.put(write.attempt);
    return write.attempt;
  });
}

export function listPuzzleAttempts(): Promise<PuzzleAttempt[]> {
  return transaction(['puzzleAttempts'], 'readonly', (tx) => promised(tx.objectStore('puzzleAttempts').getAll() as IDBRequest<PuzzleAttempt[]>));
}

export function saveLessonProgress(progress: LessonProgress): Promise<void> {
  return transaction(['lessonProgress'], 'readwrite', (tx) => void tx.objectStore('lessonProgress').put(progress));
}

export function listLessonProgress(): Promise<LessonProgress[]> {
  return transaction(['lessonProgress'], 'readonly', (tx) => promised(tx.objectStore('lessonProgress').getAll() as IDBRequest<LessonProgress[]>));
}

export async function exportBackup(): Promise<Backup> {
  const [rating, ratingHistory, games, puzzleAttempts, lessonProgress, settings] = await Promise.all([
    loadRating(),
    listRatingHistory(),
    listGames(),
    listPuzzleAttempts(),
    listLessonProgress(),
    loadSettings(),
  ]);
  return makeBackup({ rating, ratingHistory, games, puzzleAttempts, lessonProgress, settings });
}

/** Replaces every stored record with a validated backup. */
export function importBackup(backup: Backup): Promise<void> {
  return transaction(STORES, 'readwrite', (tx) => {
    for (const name of STORES) tx.objectStore(name).clear();
    tx.objectStore('meta').put(backup.rating, 'rating');
    tx.objectStore('meta').put(backup.settings, 'settings');
    for (const entry of backup.ratingHistory) tx.objectStore('ratingHistory').add(entry);
    for (const game of backup.games) tx.objectStore('games').put(game);
    for (const attempt of backup.puzzleAttempts) tx.objectStore('puzzleAttempts').put(attempt);
    for (const progress of backup.lessonProgress) tx.objectStore('lessonProgress').put(progress);
  });
}
