// What the app stores on the device, and the validation of an imported backup file.
//
// IndexedDB holds the current rating, the rating history, finished games, puzzle attempts, lesson progress and the settings. Export writes them all as one JSON file; import accepts only a file that passes validateBackup, so a hand-edited or foreign file cannot leave the app with games it cannot replay.

import type { Side } from '../../src/board/board-types.js';
import { BOT_LEVELS, type BotLevelId } from '../../src/bot/bot-levels.js';
import { HABITS, type GameReview, type ReasonKind } from '../../src/coach/index.js';
import { createGame, playMoves } from '../../src/game/game-record.js';
import type { GameEndReason, GameResult } from '../../src/game/game-status.js';
import type { GlickoRating } from '../../src/rating/glicko2.js';
import { PlayerError } from '../ui/error-text.js';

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
  /** How many of the player's moves showed each mistake reason. Learn games store it at the end from the reviews made during play; Rated games once the review after the game is done. Absent until computed. */
  readonly habits?: readonly HabitCount[];
}

export interface HabitCount {
  readonly kind: ReasonKind;
  readonly count: number;
}

/**
 * A Rated game in progress, written after each move once the player has moved. Finding one at start-up means the page was closed or reloaded mid-game: the game is then recorded as the player's resignation (or with its real result when the last move ended it).
 */
export interface RatedGameInProgress {
  readonly id: string;
  /** ISO 8601 time the game started. */
  readonly date: string;
  readonly side: Side;
  readonly level: BotLevelId;
  /** UCI moves so far, from the standard start. */
  readonly moves: readonly string[];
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

/**
 * One try at a puzzle. Saved as soon as its rating outcome is known (the first wrong move or hint, or a clean solve) and saved again under the same id when the line is finished, so leaving after a wrong move still counts.
 */
export interface PuzzleAttempt {
  /** Unique id of this try. */
  readonly id: string;
  readonly puzzleId: string;
  /** ISO 8601 time the try started. */
  readonly date: string;
  /** Rating outcome: 'solved' only for a solve without a wrong move or a hint. */
  readonly outcome: 'solved' | 'failed';
  /** True once the player reached the end of the line. */
  readonly completed: boolean;
  readonly wrongMoves: number;
  readonly hintsUsed: number;
  /** Present when this try counted for the rating (the first try of the puzzle). */
  readonly ratingChange?: { readonly before: number; readonly after: number };
}

/** Where the player is in one lesson. */
export interface LessonProgress {
  readonly lessonId: string;
  /** Index of the current item: steps first, then quiz items. */
  readonly step: number;
  /** True once the quiz is finished; stays true when the lesson is replayed. */
  readonly done: boolean;
  /** Quiz items answered right on the first try, from the last finished run. */
  readonly quizCorrect: number;
  readonly updatedAt: string;
}

export interface Backup {
  readonly app: 'xiangqi-coach';
  readonly version: 2;
  readonly exportedAt: string;
  readonly rating: GlickoRating;
  readonly ratingHistory: readonly RatingEntry[];
  readonly games: readonly StoredGame[];
  readonly puzzleAttempts: readonly PuzzleAttempt[];
  readonly lessonProgress: readonly LessonProgress[];
  readonly settings: Settings;
}

const RESULTS = ['red_wins', 'black_wins', 'draw'] as const;
const REASON_KINDS = Object.keys(HABITS) as ReasonKind[];
const REASONS = ['checkmate', 'no_legal_moves', 'perpetual_check', 'repetition', 'sixty_move_rule', 'resignation'] as const;
const LEVEL_IDS = BOT_LEVELS.map((level) => level.id);
const MAX_GAMES = 10_000;
const MAX_MOVES = 1_000;
const MAX_PUZZLE_ATTEMPTS = 100_000;
const MAX_LESSONS = 1_000;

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

function integer(value: unknown, path: string, min: number, max: number): number {
  if (!Number.isInteger(value)) fail(path, 'không phải số nguyên');
  return number(value, path, min, max);
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(path, 'không phải true/false');
  return value;
}

function ratingChange(value: unknown, path: string): { before: number; after: number } {
  const change = object(value, path);
  return { before: number(change.before, `${path}.before`, 0, 4000), after: number(change.after, `${path}.after`, 0, 4000) };
}

export function validatePuzzleAttempt(value: unknown, path = 'puzzleAttempt'): PuzzleAttempt {
  const o = object(value, path);
  const attempt: PuzzleAttempt = {
    id: string(o.id, `${path}.id`),
    puzzleId: string(o.puzzleId, `${path}.puzzleId`),
    date: isoDate(o.date, `${path}.date`),
    outcome: oneOf(o.outcome, ['solved', 'failed'] as const, `${path}.outcome`),
    completed: boolean(o.completed, `${path}.completed`),
    wrongMoves: integer(o.wrongMoves, `${path}.wrongMoves`, 0, 10_000),
    hintsUsed: integer(o.hintsUsed, `${path}.hintsUsed`, 0, 100),
  };
  return o.ratingChange === undefined ? attempt : { ...attempt, ratingChange: ratingChange(o.ratingChange, `${path}.ratingChange`) };
}

export function validateLessonProgress(value: unknown, path = 'lessonProgress'): LessonProgress {
  const o = object(value, path);
  return {
    lessonId: string(o.lessonId, `${path}.lessonId`),
    step: integer(o.step, `${path}.step`, 0, 1_000),
    done: boolean(o.done, `${path}.done`),
    quizCorrect: integer(o.quizCorrect, `${path}.quizCorrect`, 0, 1_000),
    updatedAt: isoDate(o.updatedAt, `${path}.updatedAt`),
  };
}

function unique<T>(items: readonly T[], key: (item: T) => string, path: string): readonly T[] {
  if (new Set(items.map(key)).size !== items.length) fail(path, 'có id trùng nhau');
  return items;
}

function validateHabits(value: unknown, path: string): HabitCount[] {
  const habits = array(value, path, REASON_KINDS.length).map((item, i) => {
    const o = object(item, `${path}[${i}]`);
    return { kind: oneOf(o.kind, REASON_KINDS, `${path}[${i}].kind`), count: integer(o.count, `${path}[${i}].count`, 1, MAX_MOVES) };
  });
  return [...unique(habits, (habit) => habit.kind, path)];
}

function validateMoves(value: unknown, path: string, startFen?: string): string[] {
  const moves = array(value, path, MAX_MOVES).map((move, i) => string(move, `${path}[${i}]`));
  try {
    playMoves(createGame(startFen), moves);
  } catch {
    fail(path, 'có nước đi không hợp lệ');
  }
  return moves;
}

/** A stored game, checked by replaying its moves. The review cache is dropped: it is recomputed on demand. Habit counts are kept. */
export function validateGame(value: unknown, path = 'game'): StoredGame {
  const o = object(value, path);
  const startFen = o.startFen === undefined ? undefined : string(o.startFen, `${path}.startFen`);
  const moves = validateMoves(o.moves, `${path}.moves`, startFen);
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
  return {
    ...game,
    ...(o.ratingChange === undefined ? {} : { ratingChange: ratingChange(o.ratingChange, `${path}.ratingChange`) }),
    ...(o.habits === undefined ? {} : { habits: validateHabits(o.habits, `${path}.habits`) }),
  };
}

/** The stored marker of a Rated game in progress, checked by replaying its moves. */
export function validateRatedGameInProgress(value: unknown, path = 'ratedGameInProgress'): RatedGameInProgress {
  const o = object(value, path);
  return {
    id: string(o.id, `${path}.id`),
    date: isoDate(o.date, `${path}.date`),
    side: oneOf(o.side, ['red', 'black'] as const, `${path}.side`),
    level: oneOf(o.level, LEVEL_IDS, `${path}.level`),
    moves: validateMoves(o.moves, `${path}.moves`),
  };
}

/** Parses and validates a backup file's text. Version 1 files (before puzzles and lessons) load with no attempts and no progress. Throws an Error with a Vietnamese message naming the first problem. */
export function validateBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new PlayerError('Tệp không phải JSON hợp lệ.');
  }
  try {
    const o = object(data, 'tệp');
    if (o.app !== 'xiangqi-coach') fail('app', 'không phải tệp sao lưu của ứng dụng này');
    if (o.version !== 1 && o.version !== 2) fail('version', 'phiên bản không hỗ trợ');
    const games = array(o.games, 'games', MAX_GAMES).map((game, i) => validateGame(game, `games[${i}]`));
    unique(games, (game) => game.id, 'games');
    const v1 = o.version === 1;
    const puzzleAttempts = v1 ? [] : array(o.puzzleAttempts, 'puzzleAttempts', MAX_PUZZLE_ATTEMPTS).map((item, i) => validatePuzzleAttempt(item, `puzzleAttempts[${i}]`));
    const lessonProgress = v1 ? [] : array(o.lessonProgress, 'lessonProgress', MAX_LESSONS).map((item, i) => validateLessonProgress(item, `lessonProgress[${i}]`));
    return {
      app: 'xiangqi-coach',
      version: 2,
      exportedAt: isoDate(o.exportedAt, 'exportedAt'),
      rating: validateRating(o.rating),
      ratingHistory: array(o.ratingHistory, 'ratingHistory', MAX_GAMES * 10 + MAX_PUZZLE_ATTEMPTS).map((entry, i) => validateRatingEntry(entry, `ratingHistory[${i}]`)),
      games,
      puzzleAttempts: unique(puzzleAttempts, (item) => item.id, 'puzzleAttempts'),
      lessonProgress: unique(lessonProgress, (item) => item.lessonId, 'lessonProgress'),
      settings: validateSettings(o.settings),
    };
  } catch (error) {
    if (error instanceof BackupError) throw new PlayerError(`Tệp sao lưu không hợp lệ (${error.message}).`);
    throw error;
  }
}

export function makeBackup(data: Omit<Backup, 'app' | 'version' | 'exportedAt'>, now = new Date()): Backup {
  return { app: 'xiangqi-coach', version: 2, exportedAt: now.toISOString(), ...data };
}
