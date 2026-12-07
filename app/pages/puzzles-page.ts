// Puzzles: the suggested next puzzle near the player's rating, the list filtered by theme and difficulty, and the solver at #/puzzles/<id>. Puzzles need no engine; when it is ready it explains wrong moves better.

import type { Puzzle } from '../../scripts/puzzles/puzzle-types.js';
import { loadPuzzles } from '../content/content-data.js';
import { DIFFICULTY_LABEL, playerMoveCount, THEME_LABEL } from '../puzzles/puzzle-hints.js';
import { puzzleStatuses, suggestPuzzle, type PuzzleStatus } from '../puzzles/puzzle-run.js';
import { renderPuzzleSolver } from '../puzzles/puzzle-solver-view.js';
import { routeHash, type Page } from '../router.js';
import { listPuzzleAttempts, loadRating } from '../storage/database.js';
import { h } from '../ui/dom.js';

const PAGE_SIZE = 40;
const STATUS_LABEL: Readonly<Record<PuzzleStatus, string>> = { solved: 'Đã tự giải', completed: 'Đã giải, có trợ giúp', failed: 'Chưa giải xong' };
/** Themes every list row would repeat or that another label already says. */
const QUIET_THEMES = new Set(['check', 'capture', 'mate']);

function themeText(puzzle: Puzzle): string {
  return puzzle.themes
    .filter((t) => !QUIET_THEMES.has(t))
    .map((t) => THEME_LABEL[t] ?? t)
    .join(', ');
}

function puzzleLink(puzzle: Puzzle, number: number, status: PuzzleStatus | undefined): HTMLElement {
  return h(
    'a',
    { class: `history-item puzzle-${status ?? 'new'}`, href: routeHash('puzzles', puzzle.id) },
    h('strong', {}, `Bài ${number} · ${DIFFICULTY_LABEL[puzzle.difficulty]}${status ? ` · ${STATUS_LABEL[status]}` : ''}`),
    h('span', { class: 'muted small' }, `${themeText(puzzle) || THEME_LABEL.mate} · ${playerMoveCount(puzzle)} nước · khoảng ${puzzle.rating} điểm`),
  );
}

function select(name: string, label: string, options: readonly (readonly [string, string])[]): HTMLSelectElement {
  return h('select', { name, 'aria-label': label }, ...options.map(([value, text]) => h('option', { value }, text)));
}

async function renderList(root: HTMLElement): Promise<void> {
  const [puzzles, attempts, rating] = await Promise.all([loadPuzzles(), listPuzzleAttempts(), loadRating()]);
  const statuses = puzzleStatuses(attempts);
  const numbers = new Map(puzzles.map((p, i) => [p.id, i + 1]));
  const suggested = suggestPuzzle(puzzles, rating.rating, statuses);
  const solved = [...statuses.values()].filter((s) => s !== 'failed').length;

  const present = new Set(puzzles.flatMap((p) => p.themes));
  const themeSelect = select('theme', 'Chủ đề', [['', 'Mọi chủ đề'], ...Object.entries(THEME_LABEL).filter(([id]) => present.has(id))]);
  const difficultySelect = select('difficulty', 'Độ khó', [['', 'Mọi độ khó'], ...Object.entries(DIFFICULTY_LABEL)]);
  const list = h('ul', { class: 'history', 'data-testid': 'puzzle-list' });
  const count = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const more = h('button', { class: 'button block', type: 'button' }, 'Xem thêm');
  let shown = PAGE_SIZE;

  const show = (): void => {
    const theme = themeSelect.value;
    const difficulty = Number(difficultySelect.value);
    const matches = puzzles.filter((p) => (!theme || p.themes.includes(theme)) && (!difficulty || p.difficulty === difficulty));
    count.textContent = `${matches.length} bài phù hợp.`;
    list.replaceChildren(...matches.slice(0, shown).map((p) => h('li', {}, puzzleLink(p, numbers.get(p.id) ?? 0, statuses.get(p.id)))));
    more.hidden = matches.length <= shown;
  };
  const refilter = (): void => {
    shown = PAGE_SIZE;
    show();
  };
  themeSelect.addEventListener('change', refilter);
  difficultySelect.addEventListener('change', refilter);
  more.addEventListener('click', () => {
    shown += PAGE_SIZE;
    show();
  });

  root.append(
    h('section', { class: 'card' }, h('h1', {}, 'Bài tập'), h('p', { class: 'muted' }, `${puzzles.length} thế cờ tìm nước thắng. Bạn đã giải ${solved} bài.`)),
    suggested
      ? h(
          'section',
          { class: 'card' },
          h('h2', {}, 'Bài gợi ý cho bạn'),
          h('p', { class: 'muted small' }, `Gần với điểm của bạn (${Math.round(rating.rating)}).`),
          h('a', { class: 'button primary block', href: routeHash('puzzles', suggested.id), 'data-action': 'suggested-puzzle' }, `Giải bài ${numbers.get(suggested.id) ?? ''} · ${DIFFICULTY_LABEL[suggested.difficulty]}`),
        )
      : h('section', { class: 'card' }, h('p', {}, 'Bạn đã giải hết các bài. Hãy thử lại những bài khó.')),
    h('section', { class: 'card filters' }, h('h2', {}, 'Tìm bài'), h('div', { class: 'filter-row' }, themeSelect, difficultySelect), count, list, more),
  );
  show();
}

export const puzzlesPage: Page = {
  route: 'puzzles',
  title: 'Bài tập',
  nav: { label: 'Bài tập', icon: '✦', order: 20 },
  async render(root, { params, signal }) {
    const id = params[0];
    if (!id) return renderList(root);
    const [puzzles, attempts, rating] = await Promise.all([loadPuzzles(), listPuzzleAttempts(), loadRating()]);
    if (signal.aborted) return;
    const index = puzzles.findIndex((p) => p.id === id);
    const puzzle = puzzles[index];
    if (!puzzle) {
      root.append(h('section', { class: 'card' }, h('p', {}, 'Không tìm thấy bài tập này.'), h('a', { class: 'button', href: routeHash('puzzles') }, 'Về danh sách')));
      return;
    }
    root.append(h('h1', {}, `Bài ${index + 1}`));
    const statuses = puzzleStatuses(attempts);
    statuses.set(puzzle.id, statuses.get(puzzle.id) ?? 'failed'); // the next suggestion skips the puzzle on screen
    const next = suggestPuzzle(puzzles, rating.rating, statuses);
    return renderPuzzleSolver(root, puzzle, next && next.id !== puzzle.id ? { href: routeHash('puzzles', next.id), label: 'Bài tiếp theo' } : null, signal);
  },
};
