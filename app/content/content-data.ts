// Loads the puzzle and lesson files that the build copies into dist/data/ (the service worker precaches them with the shell, so they work offline). Each file is fetched once per page load and checked against the same contract its data test uses, so a broken deploy shows an error instead of an unplayable puzzle.

import { validateLessons, type Lesson } from '../../scripts/lessons/lesson-schema.js';
import { puzzleSchemaErrors, type Puzzle } from '../../scripts/puzzles/puzzle-types.js';
import { PlayerError } from '../ui/error-text.js';

async function fetchJson(path: string): Promise<unknown> {
  const response = await fetch(path);
  if (!response.ok) throw new PlayerError('Không tải được dữ liệu bài tập và bài học. Hãy kiểm tra mạng rồi tải lại trang.');
  return response.json();
}

function checked<T>(errors: readonly string[], value: unknown, what: string): T {
  if (errors.length) {
    console.error(`${what}:`, errors.slice(0, 5));
    throw new PlayerError(`Dữ liệu ${what} bị lỗi.`);
  }
  return value as T; // validated above
}

let puzzles: Promise<readonly Puzzle[]> | null = null;
let lessons: Promise<readonly Lesson[]> | null = null;

/** Every puzzle in file order. A failed load is retried on the next call. */
export function loadPuzzles(): Promise<readonly Puzzle[]> {
  puzzles ??= fetchJson('data/puzzles.json')
    .then((raw) => checked<Puzzle[]>(Array.isArray(raw) ? raw.flatMap((p, i) => puzzleSchemaErrors(p, i)) : ['not an array'], raw, 'bài tập'))
    .catch((error: unknown) => {
      puzzles = null;
      throw error;
    });
  return puzzles;
}

/** Every lesson in file order. A failed load is retried on the next call. */
export function loadLessons(): Promise<readonly Lesson[]> {
  lessons ??= fetchJson('data/lessons.json')
    .then((raw) => checked<Lesson[]>(validateLessons(raw), raw, 'bài học'))
    .catch((error: unknown) => {
      lessons = null;
      throw error;
    });
  return lessons;
}
