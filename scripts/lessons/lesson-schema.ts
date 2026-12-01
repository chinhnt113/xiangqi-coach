// Lesson data contract (data/lessons/lessons.json) and the checks that need no engine: shape, counts, legal FENs and moves, and learner-facing text free of coordinates, UCI moves and FENs.
// Both the engine verifier (verify-lessons.ts) and the vitest suite run these checks, so the lesson player can trust any file that passes.

import { parseSquareName } from '../../src/board/board-types.js';
import { createGame, playMove, type Game } from '../../src/game/game-record.js';

export const MODULES = ['pieces', 'values', 'tactics', 'mates', 'openings', 'endgames'] as const;
export type LessonModule = (typeof MODULES)[number];

export interface TextStep {
  kind: 'text';
  text: string;
  fen?: string;
  highlights?: string[];
  arrows?: [string, string][];
}

export interface MoveStep {
  kind: 'move';
  fen: string;
  prompt: string;
  /** UCI moves that pass. */
  accept: string[];
  /** Opponent's UCI reply after a correct move. */
  reply?: string;
  correct: string;
  wrong: string;
  /** A question that nudges the learner, never the answer. */
  hint?: string;
}

export type LessonStep = TextStep | MoveStep;

export interface QuizItem {
  fen: string;
  prompt: string;
  accept: string[];
  explanation: string;
  hint?: string;
}

export interface Lesson {
  id: string;
  module: LessonModule;
  order: number;
  title: string;
  summary: string;
  steps: LessonStep[];
  quiz: QuizItem[];
  sources?: { name: string; url?: string }[];
}

export const MIN_LESSONS = 20;
export const MIN_LESSONS_PER_MODULE = 2;
export const MIN_QUIZ_PER_LESSON = 2;

const UCI_MOVE = /^[a-i][0-9][a-i][0-9]$/;
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// A square name, UCI move or FEN placement standing as its own token in prose.
const SQUARE_TOKEN = /(?<![\p{L}\p{N}])[a-i][0-9](?![\p{L}\p{N}])/u;
const UCI_TOKEN = /(?<![\p{L}\p{N}])[a-i][0-9][a-i][0-9](?![\p{L}\p{N}])/u;
const FEN_TOKEN = /[1-9kabnrcpKABNRCP]{1,9}(\/[1-9kabnrcpKABNRCP]{1,9}){2,}/;

/** Why `text` may not be shown to a learner, or null when it is fine. */
export function forbiddenTextReason(text: string): string | null {
  if (FEN_TOKEN.test(text)) return 'contains a FEN';
  if (UCI_TOKEN.test(text)) return 'contains a UCI move';
  if (SQUARE_TOKEN.test(text)) return 'contains a square coordinate';
  return null;
}

/** Path of one move-bearing position inside the lesson file, e.g. "pieces-chariot-cannon steps[2]". */
export interface PositionRef {
  lesson: Lesson;
  where: string;
  fen: string;
  accept: string[];
  reply?: string;
  isQuiz: boolean;
}

/** Every move step and quiz item, in file order. Assumes `lessons` passed validateLessons. */
export function positionRefs(lessons: readonly Lesson[]): PositionRef[] {
  return lessons.flatMap((lesson) => [
    ...lesson.steps.flatMap((step, i): PositionRef[] =>
      step.kind === 'move'
        ? [{ lesson, where: `${lesson.id} steps[${i}]`, fen: step.fen, accept: step.accept, ...(step.reply ? { reply: step.reply } : {}), isQuiz: false }]
        : [],
    ),
    ...lesson.quiz.map((item, i): PositionRef => ({ lesson, where: `${lesson.id} quiz[${i}]`, fen: item.fen, accept: item.accept, isQuiz: true })),
  ]);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/**
 * Checks the whole lesson file without an engine. Returns every problem found; an empty list means the data matches the contract, every FEN is a playable position and every accepted move and reply is legal.
 */
export function validateLessons(raw: unknown): string[] {
  const errors: string[] = [];
  if (!Array.isArray(raw)) return ['lesson file must be a JSON array'];

  const ids = new Set<string>();
  const orders = new Set<string>();
  const perModule = new Map<string, number>();

  raw.forEach((lessonRaw, li) => {
    const at = (path: string) => `lessons[${li}]${isObj(lessonRaw) && typeof lessonRaw.id === 'string' ? ` (${lessonRaw.id})` : ''}${path}`;
    const err = (path: string, message: string) => errors.push(`${at(path)}: ${message}`);
    if (!isObj(lessonRaw)) return err('', 'must be an object');
    const lesson = lessonRaw;

    const keysOk = (obj: Obj, path: string, required: string[], optional: string[]) => {
      for (const key of required) if (!(key in obj)) err(path, `missing "${key}"`);
      for (const key of Object.keys(obj)) if (!required.includes(key) && !optional.includes(key)) err(path, `unknown field "${key}"`);
    };
    const text = (value: unknown, path: string, optional = false) => {
      if (value === undefined && optional) return;
      if (!isText(value)) return err(path, 'must be a non-empty string');
      const reason = forbiddenTextReason(value);
      if (reason) err(path, `learner text ${reason}: "${value}"`);
    };
    const game = (fen: unknown, path: string): Game | null => {
      if (!isText(fen)) {
        err(path, 'FEN must be a non-empty string');
        return null;
      }
      try {
        return createGame(fen);
      } catch (e) {
        err(path, `illegal FEN "${fen}": ${(e as Error).message}`);
        return null;
      }
    };
    const moves = (g: Game | null, accept: unknown, reply: unknown, path: string) => {
      if (!Array.isArray(accept) || accept.length === 0) return err(`${path}.accept`, 'must be a non-empty array of UCI moves');
      if (new Set(accept).size !== accept.length) err(`${path}.accept`, 'has duplicate moves');
      if (reply !== undefined && (typeof reply !== 'string' || !UCI_MOVE.test(reply))) err(`${path}.reply`, `must be a UCI move, got ${JSON.stringify(reply)}`);
      for (const move of accept) {
        if (typeof move !== 'string' || !UCI_MOVE.test(move)) {
          err(`${path}.accept`, `not a UCI move: ${JSON.stringify(move)}`);
          continue;
        }
        if (!g) continue;
        if (!g.legalMoves.includes(move)) {
          err(`${path}.accept`, `illegal move ${move} in ${g.fen}`);
          continue;
        }
        if (typeof reply === 'string' && UCI_MOVE.test(reply)) {
          const next = playMove(g, move);
          if (!next.legalMoves.includes(reply)) err(`${path}.reply`, `illegal reply ${reply} after ${move} in ${g.fen}`);
        }
      }
    };
    const squares = (value: unknown, path: string) => {
      if (!Array.isArray(value)) return err(path, 'must be an array');
      for (const sq of value.flat()) {
        try {
          if (typeof sq !== 'string') throw new Error();
          parseSquareName(sq);
        } catch {
          err(path, `not a square name: ${JSON.stringify(sq)}`);
        }
      }
    };

    keysOk(lesson, '', ['id', 'module', 'order', 'title', 'summary', 'steps', 'quiz'], ['sources']);
    if (typeof lesson.id !== 'string' || !ID.test(lesson.id)) err('.id', 'must be a kebab-case string');
    else if (ids.has(lesson.id)) err('.id', 'duplicate id');
    else ids.add(lesson.id);

    if (!MODULES.includes(lesson.module as LessonModule)) err('.module', `must be one of ${MODULES.join(', ')}`);
    else perModule.set(lesson.module as string, (perModule.get(lesson.module as string) ?? 0) + 1);

    if (!Number.isInteger(lesson.order) || (lesson.order as number) < 1) err('.order', 'must be a positive integer');
    else if (orders.has(`${String(lesson.module)}:${String(lesson.order)}`)) err('.order', 'duplicate order within the module');
    else orders.add(`${String(lesson.module)}:${String(lesson.order)}`);

    text(lesson.title, '.title');
    text(lesson.summary, '.summary');

    if (!Array.isArray(lesson.steps) || lesson.steps.length === 0) err('.steps', 'must be a non-empty array');
    else
      lesson.steps.forEach((step: unknown, si) => {
        const path = `.steps[${si}]`;
        if (!isObj(step)) return err(path, 'must be an object');
        if (step.kind === 'text') {
          keysOk(step, path, ['kind', 'text'], ['fen', 'highlights', 'arrows']);
          text(step.text, `${path}.text`);
          if (step.fen !== undefined) game(step.fen, `${path}.fen`);
          if (step.highlights !== undefined) squares(step.highlights, `${path}.highlights`);
          if (step.arrows !== undefined) {
            if (!Array.isArray(step.arrows) || step.arrows.some((a) => !Array.isArray(a) || a.length !== 2)) err(`${path}.arrows`, 'must be an array of [from, to] pairs');
            else squares(step.arrows, `${path}.arrows`);
          }
        } else if (step.kind === 'move') {
          keysOk(step, path, ['kind', 'fen', 'prompt', 'accept', 'correct', 'wrong'], ['reply', 'hint']);
          const g = game(step.fen, `${path}.fen`);
          if (g && g.legalMoves.length === 0) err(`${path}.fen`, 'side to move has no legal move');
          text(step.prompt, `${path}.prompt`);
          text(step.correct, `${path}.correct`);
          text(step.wrong, `${path}.wrong`);
          text(step.hint, `${path}.hint`, true);
          moves(g, step.accept, step.reply, path);
        } else {
          err(`${path}.kind`, 'must be "text" or "move"');
        }
      });

    if (!Array.isArray(lesson.quiz) || lesson.quiz.length < MIN_QUIZ_PER_LESSON) err('.quiz', `needs at least ${MIN_QUIZ_PER_LESSON} items`);
    if (Array.isArray(lesson.quiz))
      lesson.quiz.forEach((item: unknown, qi) => {
        const path = `.quiz[${qi}]`;
        if (!isObj(item)) return err(path, 'must be an object');
        keysOk(item, path, ['fen', 'prompt', 'accept', 'explanation'], ['hint']);
        const g = game(item.fen, `${path}.fen`);
        if (g && g.legalMoves.length === 0) err(`${path}.fen`, 'side to move has no legal move');
        text(item.prompt, `${path}.prompt`);
        text(item.explanation, `${path}.explanation`);
        text(item.hint, `${path}.hint`, true);
        moves(g, item.accept, undefined, path);
      });

    if (lesson.sources !== undefined) {
      if (!Array.isArray(lesson.sources)) err('.sources', 'must be an array');
      else
        lesson.sources.forEach((source: unknown, i) => {
          const path = `.sources[${i}]`;
          if (!isObj(source)) return err(path, 'must be an object');
          keysOk(source, path, ['name'], ['url']);
          if (!isText(source.name)) err(`${path}.name`, 'must be a non-empty string');
          if (source.url !== undefined && (typeof source.url !== 'string' || !/^https:\/\/\S+$/.test(source.url))) err(`${path}.url`, 'must be an https URL');
        });
    }
  });

  if (raw.length < MIN_LESSONS) errors.push(`need at least ${MIN_LESSONS} lessons, found ${raw.length}`);
  for (const module of MODULES) {
    const count = perModule.get(module) ?? 0;
    if (count < MIN_LESSONS_PER_MODULE) errors.push(`module "${module}" needs at least ${MIN_LESSONS_PER_MODULE} lessons, found ${count}`);
  }
  return errors;
}
