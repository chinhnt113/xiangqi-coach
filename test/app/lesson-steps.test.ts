// Lesson player rules: item order, move matching (multi-accept steps follow the first accepted move and its reply), statuses and the lesson to continue.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Lesson } from '../../scripts/lessons/lesson-schema.js';
import { createGame, playMoves } from '../../src/game/game-record.js';
import { courseOrder, lessonItems, lessonStatus, matchLessonMove, nextLesson } from '../../app/lessons/lesson-steps.js';
import type { LessonProgress } from '../../app/storage/storage-schema.js';

const lessons = JSON.parse(readFileSync(new URL('../../data/lessons/lessons.json', import.meta.url), 'utf8')) as Lesson[];

const progress = (lessonId: string, done: boolean): LessonProgress => ({ lessonId, step: 1, done, quizCorrect: 0, updatedAt: '2026-12-01T10:00:00.000Z' });

describe('matchLessonMove', () => {
  it('rejects a move that is not accepted', () => {
    expect(matchLessonMove(['h2e2', 'b2e2'], 'h9g7', 'h0g2')).toEqual({ kind: 'wrong' });
  });

  it('plays the accepted move and the scripted reply', () => {
    expect(matchLessonMove(['h2e2', 'b2e2'], 'h9g7', 'h2e2')).toEqual({ kind: 'correct', line: ['h2e2', 'h9g7'], scripted: false });
  });

  it('follows the first accepted move and its reply when the player found another accepted move', () => {
    expect(matchLessonMove(['h2e2', 'b2e2'], 'h9g7', 'b2e2')).toEqual({ kind: 'correct', line: ['h2e2', 'h9g7'], scripted: true });
  });

  it("keeps the player's own move when the step has no reply", () => {
    expect(matchLessonMove(['e7d7', 'e7e8'], undefined, 'e7e8')).toEqual({ kind: 'correct', line: ['e7e8'], scripted: false });
  });

  it('gives a playable line for every accepted move of every lesson', () => {
    for (const lesson of lessons) {
      for (const item of lessonItems(lesson)) {
        if (item.kind === 'text') continue;
        const data = item.kind === 'move' ? item.step : item.item;
        const reply = item.kind === 'move' ? item.step.reply : undefined;
        for (const move of data.accept) {
          const match = matchLessonMove(data.accept, reply, move);
          if (match.kind !== 'correct') throw new Error(`${lesson.id}: ${move} not accepted`);
          expect(() => playMoves(createGame(data.fen), match.line), `${lesson.id} ${move}`).not.toThrow();
        }
      }
    }
  });
});

describe('lessonItems', () => {
  it('lists the steps, then the quiz items numbered', () => {
    const lesson = lessons[0];
    if (!lesson) throw new Error('no lessons');
    const items = lessonItems(lesson);
    expect(items).toHaveLength(lesson.steps.length + lesson.quiz.length);
    expect(items.slice(0, lesson.steps.length).map((i) => i.kind)).toEqual(lesson.steps.map((s) => s.kind));
    expect(items.slice(lesson.steps.length).map((i) => (i.kind === 'quiz' ? `${i.number}/${i.total}` : i.kind))).toEqual(lesson.quiz.map((_, i) => `${i + 1}/${lesson.quiz.length}`));
  });
});

describe('lesson status and course order', () => {
  const course = [
    { id: 'end-1', module: 'endgames', order: 1 },
    { id: 'pieces-2', module: 'pieces', order: 2 },
    { id: 'pieces-1', module: 'pieces', order: 1 },
    { id: 'mates-1', module: 'mates', order: 1 },
  ] as const;

  it('orders by module, then order', () => {
    expect(courseOrder(course).map((l) => l.id)).toEqual(['pieces-1', 'pieces-2', 'mates-1', 'end-1']);
  });

  it('reads new, in progress and done from the saved progress', () => {
    expect(lessonStatus(undefined)).toBe('new');
    expect(lessonStatus(progress('x', false))).toBe('in-progress');
    expect(lessonStatus(progress('x', true))).toBe('done');
  });

  it('continues the lesson in progress first, then the first new one', () => {
    expect(nextLesson(course, new Map())?.id).toBe('pieces-1');
    expect(nextLesson(course, new Map([['pieces-1', progress('pieces-1', true)]]))?.id).toBe('pieces-2');
    expect(nextLesson(course, new Map([['pieces-1', progress('pieces-1', true)], ['mates-1', progress('mates-1', false)]]))?.id).toBe('mates-1');
    expect(nextLesson(course, new Map(course.map((l) => [l.id, progress(l.id, true)])))).toBeNull();
  });
});
