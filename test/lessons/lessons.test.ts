// The lesson file must satisfy the contract the lesson player relies on. Engine checks live in scripts/lessons/verify-lessons.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MODULES, forbiddenTextReason, validateLessons, type Lesson } from '../../scripts/lessons/lesson-schema.js';
import { withinTolerance } from '../../scripts/lessons/score-tolerance.js';

const raw: unknown = JSON.parse(readFileSync(new URL('../../data/lessons/lessons.json', import.meta.url), 'utf8'));

describe('data/lessons/lessons.json', () => {
  it('passes every engine-free contract check', () => {
    expect(validateLessons(raw)).toEqual([]);
  });

  it('has at least 20 lessons, two per module, two quiz items each, unique ids', () => {
    const lessons = raw as Lesson[];
    expect(lessons.length).toBeGreaterThanOrEqual(20);
    for (const module of MODULES) expect(lessons.filter((l) => l.module === module).length).toBeGreaterThanOrEqual(2);
    for (const lesson of lessons) expect(lesson.quiz.length).toBeGreaterThanOrEqual(2);
    expect(new Set(lessons.map((l) => l.id)).size).toBe(lessons.length);
  });
});

describe('validateLessons', () => {
  const badFen = 'not a fen';
  const lesson = (overrides: Record<string, unknown> = {}) => ({
    id: 'x',
    module: 'pieces',
    order: 1,
    title: 'Xe',
    summary: 'Xe đi thẳng.',
    steps: [{ kind: 'move', fen: '4k4/9/9/9/9/9/9/9/9/R2K5 w', prompt: 'Ăn', accept: ['a0a9'], correct: 'Đúng', wrong: 'Sai' }],
    quiz: [
      { fen: '4k4/9/9/9/9/9/9/9/9/R2K5 w', prompt: 'Đi', accept: ['a0a1'], explanation: 'Vì vậy' },
      { fen: '4k4/9/9/9/9/9/9/9/9/R2K5 w', prompt: 'Đi', accept: ['a0a2'], explanation: 'Vì vậy' },
    ],
    ...overrides,
  });
  const errorsFor = (overrides: Record<string, unknown>) => validateLessons([lesson(overrides)]).filter((e) => !/^(need at least|module ")/.test(e));

  it('accepts a minimal valid lesson apart from the counts', () => {
    expect(errorsFor({})).toEqual([]);
  });

  it('rejects illegal FENs, illegal moves, illegal replies and unknown fields', () => {
    expect(errorsFor({ quiz: [{ fen: badFen, prompt: 'Đi', accept: ['a0a1'], explanation: 'x' }] }).join('\n')).toMatch(/illegal FEN/);
    expect(errorsFor({ steps: [{ kind: 'move', fen: '4k4/9/9/9/9/9/9/9/9/R2K5 w', prompt: 'p', accept: ['a0b1'], correct: 'c', wrong: 'w' }] }).join('\n')).toMatch(/illegal move a0b1/);
    expect(errorsFor({ steps: [{ kind: 'move', fen: '4k4/9/9/9/9/9/9/9/9/R2K5 w', prompt: 'p', accept: ['a0a1'], reply: 'e9e7', correct: 'c', wrong: 'w' }] }).join('\n')).toMatch(/illegal reply/);
    expect(errorsFor({ extra: 1 }).join('\n')).toMatch(/unknown field "extra"/);
    expect(errorsFor({ module: 'tricks' }).join('\n')).toMatch(/module/);
  });

  it('flags duplicate ids and missing quiz items', () => {
    expect(validateLessons([lesson(), lesson()]).join('\n')).toMatch(/duplicate id/);
    expect(errorsFor({ quiz: [] }).join('\n')).toMatch(/at least 2 items/);
  });
});

describe('forbiddenTextReason', () => {
  it('rejects coordinates, UCI moves and FENs in learner text', () => {
    expect(forbiddenTextReason('Xe tới e4 ăn Mã')).toMatch(/coordinate/);
    expect(forbiddenTextReason('Đi h2e2')).toMatch(/UCI/);
    expect(forbiddenTextReason('rnbakabnr/9/1c5c1/p1p1p1p1p/9')).toMatch(/FEN/);
  });

  it('allows Vietnamese move names and numbers', () => {
    expect(forbiddenTextReason('Pháo 2 bình 5, Mã 8 tiến 7. Pháo đáng 4,5.')).toBeNull();
  });
});

describe('withinTolerance', () => {
  it('compares centipawns within 50 and mates within one move', () => {
    expect(withinTolerance({ mate: null, cp: 300 }, { mate: null, cp: 251 })).toBe(true);
    expect(withinTolerance({ mate: null, cp: 300 }, { mate: null, cp: 249 })).toBe(false);
    expect(withinTolerance({ mate: 3, cp: null }, { mate: 4, cp: null })).toBe(true);
    expect(withinTolerance({ mate: 3, cp: null }, { mate: 5, cp: null })).toBe(false);
    expect(withinTolerance({ mate: 3, cp: null }, { mate: null, cp: 900 })).toBe(false);
    expect(withinTolerance({ mate: null, cp: 900 }, { mate: 7, cp: null })).toBe(true);
    expect(withinTolerance({ mate: -5, cp: null }, { mate: -4, cp: null })).toBe(true);
    expect(withinTolerance({ mate: -5, cp: null }, { mate: -3, cp: null })).toBe(false);
  });
});
