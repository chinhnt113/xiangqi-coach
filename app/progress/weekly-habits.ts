// Habits per week for the Progress page: how often each mistake reason recurred in the finished games of each ISO week (Monday to Sunday, local time).

import type { ReasonKind } from '../../src/coach/index.js';
import type { StoredGame } from '../storage/storage-schema.js';
import { storedHabits } from './game-habits.js';

export interface WeekHabits {
  /** "2026-W49". */
  readonly key: string;
  /** Monday of the week, local midnight. */
  readonly start: Date;
  /** Games with habit counts that week. */
  readonly games: number;
  /** Occurrences of each habit, most frequent first. */
  readonly counts: readonly { readonly kind: ReasonKind; readonly count: number }[];
}

const DAY_MS = 86_400_000;

/** ISO 8601 week of the local calendar date of `date`. */
export function isoWeek(date: Date): { year: number; week: number; monday: Date } {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekday = (day.getDay() + 6) % 7; // Monday 0 .. Sunday 6
  const monday = new Date(day.getFullYear(), day.getMonth(), day.getDate() - weekday);
  const thursday = new Date(day.getFullYear(), day.getMonth(), day.getDate() - weekday + 3); // its year is the ISO year
  const firstThursday = new Date(thursday.getFullYear(), 0, 4 - ((new Date(thursday.getFullYear(), 0, 4).getDay() + 6) % 7) + 3);
  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * DAY_MS)); // round absorbs DST hours
  return { year: thursday.getFullYear(), week, monday };
}

/** Weeks with at least one game whose habits are counted, newest first. A habit's count is the number of the player's moves that showed it. Games whose counts are not computed yet are left out. */
export function weeklyHabits(games: readonly Pick<StoredGame, 'date' | 'review' | 'habits'>[]): WeekHabits[] {
  const weeks = new Map<string, { start: Date; games: number; counts: Map<ReasonKind, number> }>();
  for (const game of games) {
    const habits = storedHabits(game);
    if (!habits) continue;
    const { year, week, monday } = isoWeek(new Date(game.date));
    const key = `${year}-W${String(week).padStart(2, '0')}`;
    const entry = weeks.get(key) ?? { start: monday, games: 0, counts: new Map<ReasonKind, number>() };
    entry.games += 1;
    for (const { kind, count } of habits) entry.counts.set(kind, (entry.counts.get(kind) ?? 0) + count);
    weeks.set(key, entry);
  }
  return [...weeks.entries()]
    .map(([key, entry]) => ({
      key,
      start: entry.start,
      games: entry.games,
      counts: [...entry.counts.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.start.getTime() - a.start.getTime());
}
