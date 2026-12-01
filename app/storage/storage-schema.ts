// What the app stores on the device, and the validation of an imported backup file.
//
// IndexedDB holds the current rating, the rating history, finished games and the settings. Export writes them all as one JSON file; import accepts only a file that passes validateBackup, so a hand-edited or foreign file cannot leave the app with games it cannot replay.

import type { Side } from '../../src/board/board-types.js';
import { BOT_LEVELS, type BotLevelId } from '../../src/bot/bot-levels.js';
import type { GameReview } from '../../src/coach/index.js';
import { createGame, playMoves } from '../../src/game/game-record.js';
import type { GameEndReason, GameResult } from '../../src/game/game-status.js';
import type { GlickoRating } from '../../src/rating/glicko2.js';

export type GameMode = 'learn' | 'rated';

export interface Settings {
  /** Learn mode: ask about the opponent's threats before each player move. */
  readonly threatWarnings: boolean;
}

export const DEFAULT_SETTINGS: Settings = { threatWarnings: true };

export interface StoredGame {
  /** Unique id, also the review route parameter. */
  readonly id: string;
  /** ISO 8601 time the game ended. */
  readonly date: string;
  readonly side: Side;
  readonly level: BotLevelId;
  readonly mode: GameMode;
  /** Start position; absent for the standard start. */
  readonly startFen?: string;
  /** UCI moves in order. */
  readonly moves: readonly string[];
  readonly result: Exclude<GameResult, 'ongoing'>;
  readonly reason: GameEndReason;
  /** Rated games: rating before and after the game. */
  readonly ratingChange?: { readonly before: number; readonly after: number };
  /** Review of the player's moves, computed on first open and kept. Never imported from a file. */
  readonly review?: GameReview;
}

/** One rating update. Puzzles add entries with source 'puzzle'. */
export interface RatingEntry {
  readonly date: string;
  readonly source: 'game' | 'puzzle';
  /** Game or puzzle id. */
  readonly ref: string;
  readonly before: GlickoRating;
  readonly after: GlickoRating;
}

export interface Backup {
  readonly app: 'xiangqi-coach';
  readonly version: 1;
  readonly exportedAt: string;
  readonly rating: GlickoRating;
  readonly ratingHistory: readonly RatingEntry[];
  readonly games: readonly StoredGame[];
  readonly settings: Settings;
}

const RESULTS = ['red_wins', 'black_wins', 'draw'] as const;
const REASONS = ['checkmate', 'no_legal_moves', 'perpetual_check', 'repetition', 'sixty_move_rule', 'resignation'] as const;
const LEVEL_IDS = BOT_LEVELS.map((level) => level.id);
const MAX_GAMES = 10_000;
const MAX_MOVES = 1_000;

class BackupError extends Error {}

type Json = Record<string, unknown>;

function fail(path: string, problem: string): never {
  throw new BackupError(`${path}: ${problem}`);
}

function object(value: unknown, path: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'không phải đối tượng');
  return value as Json;
}

function array(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value)) fail(path, 'không phải danh sách');
  if (value.length > max) fail(path, `quá ${max} phần tử`);
  return value;
}

function string(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) fail(path, 'không phải chuỗi hợp lệ');
  return value;
}

function isoDate(value: unknown, path: string): string {
  const text = string(value, path);
  if (Number.isNaN(Date.parse(text))) fail(path, 'không phải ngày giờ');
  return text;
}

function number(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(path, `không phải số từ ${min} đến ${max}`);
  return value;
}

function oneOf<T extends string | number>(value: unknown, allowed: readonly T[], path: string): T {
  if (!allowed.includes(value as T)) fail(path, `giá trị không hợp lệ`);
  return value as T;
}

export function validateRating(value: unknown, path = 'rating'): GlickoRating {
  const o = object(value, path);
  return {
    rating: number(o.rating, `${path}.rating`, 0, 4000),
    rd: number(o.rd, `${path}.rd`, 1, 350),
    volatility: number(o.volatility, `${path}.volatility`, 1e-6, 1),
  };
}

function validateRatingEntry(value: unknown, path: string): RatingEntry {
  const o = object(value, path);
  return {
    date: isoDate(o.date, `${path}.date`),
    source: oneOf(o.source, ['game', 'puzzle'] as const, `${path}.source`),
    ref: string(o.ref, `${path}.ref`),
    before: validateRating(o.before, `${path}.before`),
    after: validateRating(o.after, `${path}.after`),
  };
}

export function validateSettings(value: unknown, path = 'settings'): Settings {
  const o = object(value, path);
  if (typeof o.threatWarnings !== 'boolean') fail(`${path}.threatWarnings`, 'không phải true/false');
  return { threatWarnings: o.threatWarnings };
}

/** A stored game, checked by replaying its moves. The review cache is dropped: it is recomputed on demand. */
export function validateGame(value: unknown, path = 'game'): StoredGame {
  const o = object(value, path);
  const moves = array(o.moves, `${path}.moves`, MAX_MOVES).map((move, i) => string(move, `${path}.moves[${i}]`));
  const startFen = o.startFen === undefined ? undefined : string(o.startFen, `${path}.startFen`);
  try {
    playMoves(createGame(startFen), moves);
  } catch {
    fail(`${path}.moves`, 'có nước đi không hợp lệ');
  }
  const game: StoredGame = {
    id: string(o.id, `${path}.id`),
    date: isoDate(o.date, `${path}.date`),
    side: oneOf(o.side, ['red', 'black'] as const, `${path}.side`),
    level: oneOf(o.level, LEVEL_IDS, `${path}.level`),
    mode: oneOf(o.mode, ['learn', 'rated'] as const, `${path}.mode`),
    ...(startFen === undefined ? {} : { startFen }),
    moves,
    result: oneOf(o.result, RESULTS, `${path}.result`),
    reason: oneOf(o.reason, REASONS, `${path}.reason`),
  };
  if (o.ratingChange === undefined) return game;
  const change = object(o.ratingChange, `${path}.ratingChange`);
  return {
    ...game,
    ratingChange: { before: number(change.before, `${path}.ratingChange.before`, 0, 4000), after: number(change.after, `${path}.ratingChange.after`, 0, 4000) },
  };
}

/** Parses and validates a backup file's text. Throws an Error with a Vietnamese message naming the first problem. */
export function validateBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Tệp không phải JSON hợp lệ.');
  }
  try {
    const o = object(data, 'tệp');
    if (o.app !== 'xiangqi-coach') fail('app', 'không phải tệp sao lưu của ứng dụng này');
    if (o.version !== 1) fail('version', 'phiên bản không hỗ trợ');
    const games = array(o.games, 'games', MAX_GAMES).map((game, i) => validateGame(game, `games[${i}]`));
    if (new Set(games.map((game) => game.id)).size !== games.length) fail('games', 'có id trùng nhau');
    return {
      app: 'xiangqi-coach',
      version: 1,
      exportedAt: isoDate(o.exportedAt, 'exportedAt'),
      rating: validateRating(o.rating),
      ratingHistory: array(o.ratingHistory, 'ratingHistory', MAX_GAMES * 10).map((entry, i) => validateRatingEntry(entry, `ratingHistory[${i}]`)),
      games,
      settings: validateSettings(o.settings),
    };
  } catch (error) {
    if (error instanceof BackupError) throw new Error(`Tệp sao lưu không hợp lệ (${error.message}).`);
    throw error;
  }
}

export function makeBackup(data: Omit<Backup, 'app' | 'version' | 'exportedAt'>, now = new Date()): Backup {
  return { app: 'xiangqi-coach', version: 1, exportedAt: now.toISOString(), ...data };
}
