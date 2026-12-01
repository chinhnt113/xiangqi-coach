// Lesson rules the lesson player follows, as pure functions over the lesson data: the order of a lesson's items, matching the player's move against a step, and the saved status of each lesson.

import { MODULES, type Lesson, type LessonModule, type MoveStep, type QuizItem, type TextStep } from '../../scripts/lessons/lesson-schema.js';
import type { LessonProgress } from '../storage/storage-schema.js';

export const MODULE_LABEL: Readonly<Record<LessonModule, string>> = {
  pieces: 'Cách đi các quân',
  values: 'Giá trị quân và đổi quân',
  tactics: 'Đòn chiến thuật cơ bản',
  mates: 'Sát cục cơ bản',
  openings: 'Khai cuộc',
  endgames: 'Tàn cuộc cơ bản',
};

/** One screen of a lesson: the steps in order, then the quiz items. */
export type LessonItem =
  | { readonly kind: 'text'; readonly step: TextStep }
  | { readonly kind: 'move'; readonly step: MoveStep }
  | { readonly kind: 'quiz'; readonly item: QuizItem; readonly number: number; readonly total: number };

export function lessonItems(lesson: Pick<Lesson, 'steps' | 'quiz'>): LessonItem[] {
  return [
    ...lesson.steps.map((step): LessonItem => (step.kind === 'text' ? { kind: 'text', step } : { kind: 'move', step })),
    ...lesson.quiz.map((item, i): LessonItem => ({ kind: 'quiz', item, number: i + 1, total: lesson.quiz.length })),
  ];
}

export type StepMatch =
  | { readonly kind: 'wrong' }
  /** `line` is what the board plays from the step position. `scripted` is true when the lesson continues with its own first accepted move instead of the player's. */
  | { readonly kind: 'correct'; readonly line: readonly string[]; readonly scripted: boolean };

/**
 * Matches the player's move against a step's accepted moves. A step with a scripted reply continues along its first accepted move and that reply, since the lesson text describes that line; without a reply the board keeps the player's own move.
 */
export function matchLessonMove(accept: readonly string[], reply: string | undefined, uci: string): StepMatch {
  const first = accept[0];
  if (!first || !accept.includes(uci)) return { kind: 'wrong' };
  if (reply === undefined) return { kind: 'correct', line: [uci], scripted: false };
  return { kind: 'correct', line: [first, reply], scripted: uci !== first };
}

export type LessonStatus = 'new' | 'in-progress' | 'done';

export function lessonStatus(progress: LessonProgress | undefined): LessonStatus {
  if (!progress) return 'new';
  return progress.done ? 'done' : 'in-progress';
}

/** Lessons in course order: by module as MODULES lists them, then by order. */
export function courseOrder<L extends Pick<Lesson, 'module' | 'order'>>(lessons: readonly L[]): L[] {
  return [...lessons].sort((a, b) => MODULES.indexOf(a.module) - MODULES.indexOf(b.module) || a.order - b.order);
}

/** The lesson to continue: the first one in progress, else the first not done, in course order; null when all are done. */
export function nextLesson<L extends Pick<Lesson, 'id' | 'module' | 'order'>>(lessons: readonly L[], progress: ReadonlyMap<string, LessonProgress>): L | null {
  const ordered = courseOrder(lessons);
  return ordered.find((l) => lessonStatus(progress.get(l.id)) === 'in-progress') ?? ordered.find((l) => lessonStatus(progress.get(l.id)) === 'new') ?? null;
}
