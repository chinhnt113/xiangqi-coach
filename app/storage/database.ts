// IndexedDB storage with a tiny promise wrapper and no dependencies.
//
// Stores: `meta` (key-value: 'rating', 'settings'), `ratingHistory` (auto-increment), `games` (keyPath 'id'). Pages read and write through the functions below only.

import { DEFAULT_RATING, type GlickoRating } from '../../src/rating/glicko2.js';
import { DEFAULT_SETTINGS, makeBackup, validateRating, validateSettings, type Backup, type RatingEntry, type Settings, type StoredGame } from './storage-schema.js';

const DB_NAME = 'xiangqi-coach';
const DB_VERSION = 1;
type StoreName = 'meta' | 'ratingHistory' | 'games';
const STORES: readonly StoreName[] = ['meta', 'ratingHistory', 'games'];

let opening: Promise<IDBDatabase> | null = null;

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
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Cannot open IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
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

export async function loadRating(): Promise<GlickoRating> {
  const stored = await transaction(['meta'], 'readonly', (tx) => promised(tx.objectStore('meta').get('rating')));
  try {
    return stored === undefined ? DEFAULT_RATING : validateRating(stored);
  } catch {
    return DEFAULT_RATING;
  }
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

/** Saves a finished game and, for a rated game, the new rating and its history entry, atomically. */
export function saveFinishedGame(game: StoredGame, rating?: { entry: RatingEntry }): Promise<void> {
  return transaction(['games', 'meta', 'ratingHistory'], 'readwrite', (tx) => {
    tx.objectStore('games').put(game);
    if (rating) {
      tx.objectStore('meta').put(rating.entry.after, 'rating');
      tx.objectStore('ratingHistory').add(rating.entry);
    }
  });
}

/** Saves the computed review of a stored game. */
export async function saveGameReview(id: string, review: NonNullable<StoredGame['review']>): Promise<void> {
  await transaction(['games'], 'readwrite', async (tx) => {
    const store = tx.objectStore('games');
    const game = (await promised(store.get(id))) as StoredGame | undefined;
    if (game) store.put({ ...game, review });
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

export async function exportBackup(): Promise<Backup> {
  const [rating, ratingHistory, games, settings] = await Promise.all([loadRating(), listRatingHistory(), listGames(), loadSettings()]);
  return makeBackup({ rating, ratingHistory, games, settings });
}

/** Replaces every stored record with a validated backup. */
export function importBackup(backup: Backup): Promise<void> {
  return transaction(STORES, 'readwrite', (tx) => {
    for (const name of STORES) tx.objectStore(name).clear();
    tx.objectStore('meta').put(backup.rating, 'rating');
    tx.objectStore('meta').put(backup.settings, 'settings');
    for (const entry of backup.ratingHistory) tx.objectStore('ratingHistory').add(entry);
    for (const game of backup.games) tx.objectStore('games').put(game);
  });
}
