// Habits grouped by ISO week for the Progress page.
import { describe, expect, it } from 'vitest';
import type { GameReview } from '../../src/coach/index.js';
import { habitCounts } from '../../app/progress/game-habits.js';
import { isoWeek, weeklyHabits } from '../../app/progress/weekly-habits.js';

// Noon UTC keeps the local calendar date the same in every time zone from UTC-11 to UTC+11.
const at = (day: string): Date => new Date(`${day}T12:00:00Z`);

const review = (habits: GameReview['habits']): GameReview => ({ reviews: [], grades: { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 }, habits });
const habit = (kind: GameReview['habits'][number]['kind'], plies: number[]): GameReview['habits'][number] => ({ kind, plies, moveNumbers: plies.map((p) => Math.ceil(p / 2)) });

describe('isoWeek', () => {
  it.each([
    ['2026-12-01', 2026, 49, '2026-11-30'], // Tuesday
    ['2026-11-30', 2026, 49, '2026-11-30'], // Monday
    ['2026-12-06', 2026, 49, '2026-11-30'], // Sunday
    ['2021-01-03', 2020, 53, '2020-12-28'], // Sunday that belongs to the last week of the previous year
    ['2024-12-30', 2025, 1, '2024-12-30'], // Monday that starts week 1 of the next year
    ['2026-01-01', 2026, 1, '2025-12-29'],
  ])('%s is %i-W%i starting %s', (day, year, week, monday) => {
    const result = isoWeek(at(day));
    expect([result.year, result.week]).toEqual([year, week]);
    const m = result.monday;
    expect(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-${String(m.getDate()).padStart(2, '0')}`).toBe(monday);
  });
});

describe('weeklyHabits', () => {
  it('sums habit occurrences per week from stored counts or stored reviews, newest week first, skipping games not counted yet', () => {
    const weeks = weeklyHabits([
      { date: at('2026-11-24').toISOString(), review: review([habit('ignored_threat', [3, 9]), habit('loses_material', [5])]) },
      { date: at('2026-12-01').toISOString(), review: review([habit('loses_material', [7])]) },
      { date: at('2026-12-03').toISOString(), habits: [{ kind: 'loses_material', count: 2 }, { kind: 'missed_capture', count: 1 }] },
      { date: at('2026-12-02').toISOString() },
    ]);
    expect(weeks.map((w) => ({ key: w.key, games: w.games, counts: w.counts }))).toEqual([
      { key: '2026-W49', games: 2, counts: [{ kind: 'loses_material', count: 3 }, { kind: 'missed_capture', count: 1 }] },
      { key: '2026-W48', games: 1, counts: [{ kind: 'ignored_threat', count: 2 }, { kind: 'loses_material', count: 1 }] },
    ]);
  });

  it('counts each reason once per move', () => {
    const reasons = (...kinds: ('positional' | 'ignored_threat' | 'loses_material')[]) => ({ reasons: kinds.map((kind) => ({ kind }) as GameReview['reviews'][number]['reasons'][number]) });
    expect(habitCounts([reasons('ignored_threat', 'loses_material'), reasons(), reasons('ignored_threat', 'ignored_threat')])).toEqual([
      { kind: 'ignored_threat', count: 2 },
      { kind: 'loses_material', count: 1 },
    ]);
  });

  it('is empty without counted games', () => {
    expect(weeklyHabits([{ date: at('2026-12-01').toISOString() }])).toEqual([]);
  });
});
