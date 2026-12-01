// IndexedDB storage with a tiny promise wrapper and no dependencies.
//
// Stores: `meta` (key-value: 'rating', 'settings', 'ratedGameInProgress'), `ratingHistory` (auto-increment), `games` (keyPath 'id'), `puzzleAttempts` (keyPath 'id'), `lessonProgress` (keyPath 'lessonId'; added in version 2). Pages read and write through the functions below only.

import { DEFAULT_RATING, updateFromPuzzle, type GlickoRating } from '../../src/rating/glicko2.js';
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

const RATED_IN_PROGRESS = 'ratedGameInProgress';

/** Saves a finished game and, for a rated game, the new rating and its history entry, atomically. Also clears the in-progress marker of the same game. */
export function saveFinishedGame(game: StoredGame, rating?: { entry: RatingEntry }): Promise<void> {
  return transaction(['games', 'meta', 'ratingHistory'], 'readwrite', async (tx) => {
    tx.objectStore('games').put(game);
    const meta = tx.objectStore('meta');
    if (rating) {
      meta.put(rating.entry.after, 'rating');
      tx.objectStore('ratingHistory').add(rating.entry);
    }
    const marker = (await promised(meta.get(RATED_IN_PROGRESS))) as Partial<RatedGameInProgress> | undefined;
    if (marker?.id === game.id) meta.delete(RATED_IN_PROGRESS);
  });
}

/** Writes the marker of the Rated game in progress (see RatedGameInProgress). */
export function saveRatedGameInProgress(marker: RatedGameInProgress): Promise<void> {
  return transaction(['meta'], 'readwrite', (tx) => void tx.objectStore('meta').put(marker, RATED_IN_PROGRESS));
}

/**
 * Records the Rated game `id` left in progress by a closed or reloaded page: `record` turns the marker into the finished game and its rating entry from the stored rating, and the game, the rating, the history entry and the cleared marker are written in one transaction. Resolves with the saved game, or null when the marker is gone or belongs to another game. A marker that fails validation is dropped.
 */
export function settleRatedGameInProgress(
  id: string,
  record: (marker: RatedGameInProgress, rating: GlickoRating) => { game: StoredGame; entry: RatingEntry },
): Promise<StoredGame | null> {
  return transaction(['games', 'meta', 'ratingHistory'], 'readwrite', async (tx) => {
    const meta = tx.objectStore('meta');
    const stored: unknown = await promised(meta.get(RATED_IN_PROGRESS));
    if ((stored as Partial<RatedGameInProgress> | undefined)?.id !== id) return null;
    meta.delete(RATED_IN_PROGRESS);
    let marker: RatedGameInProgress;
    try {
      marker = validateRatedGameInProgress(stored);
    } catch (error) {
      console.error('Dropped an invalid Rated game marker', error);
      return null;
    }
    const { game, entry } = record(marker, storedRating(await promised(meta.get('rating'))));
    tx.objectStore('games').put(game);
    meta.put(entry.after, 'rating');
    tx.objectStore('ratingHistory').add(entry);
    return game;
  });
}

/** The marker of the Rated game in progress, if any, unvalidated except for its id. */
export async function ratedGameInProgressId(): Promise<string | null> {
  const stored = (await transaction(['meta'], 'readonly', (tx) => promised(tx.objectStore('meta').get(RATED_IN_PROGRESS)))) as Partial<RatedGameInProgress> | undefined;
  return typeof stored?.id === 'string' ? stored.id : null;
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
 * Saves a puzzle try. The first try of a puzzle also updates the rating with updateFromPuzzle and adds a 'puzzle' history entry, in the same transaction; a later save of the same try keeps its rating change. Resolves with the stored try.
 */
export function savePuzzleAttempt(attempt: PuzzleAttempt, puzzleRating: number): Promise<PuzzleAttempt> {
  return transaction(['puzzleAttempts', 'meta', 'ratingHistory'], 'readwrite', async (tx) => {
    const attempts = tx.objectStore('puzzleAttempts');
    const all = (await promised(attempts.getAll())) as PuzzleAttempt[];
    const existing = all.find((a) => a.id === attempt.id);
    let stored: PuzzleAttempt = existing?.ratingChange ? { ...attempt, ratingChange: existing.ratingChange } : attempt;
    const first = !all.some((a) => a.puzzleId === attempt.puzzleId && a.id !== attempt.id);
    if (first && !existing) {
      const meta = tx.objectStore('meta');
      const before = storedRating(await promised(meta.get('rating')));
      const after = updateFromPuzzle(before, puzzleRating, attempt.outcome === 'solved');
      meta.put(after, 'rating');
      const entry: RatingEntry = { date: new Date().toISOString(), source: 'puzzle', ref: attempt.puzzleId, before, after };
      tx.objectStore('ratingHistory').add(entry);
      stored = { ...stored, ratingChange: { before: before.rating, after: after.rating } };
    }
    attempts.put(stored);
    return stored;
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
