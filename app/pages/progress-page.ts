// Progress: current rating with its uncertainty, the suggested bot level, the rating chart (Rated games and puzzles), habits per week from every finished game (chart and text), puzzle and lesson totals, and the way into the game history.
//
// A game whose habit counts are missing (a Rated game whose review did not finish, a Learn game with a move the coach could not review, or a game from before counts were stored) is reviewed here, one game at a time, while the page stays open; leaving stops it between moves. When the engine is not loaded yet the page only offers a button, so opening Progress never starts the 50 MB download.

import { HABITS } from '../../src/coach/index.js';
import { suggestBotLevel } from '../../src/rating/glicko2.js';
import { loadLessons } from '../content/content-data.js';
import { engineStatus, whenEngineReady } from '../engine/engine-service.js';
import { lessonStatus } from '../lessons/lesson-steps.js';
import { storedHabits, storeGameHabits } from '../progress/game-habits.js';
import { habitChart } from '../progress/habit-chart.js';
import { ratingChart } from '../progress/rating-chart.js';
import { weeklyHabits } from '../progress/weekly-habits.js';
import { puzzleStatuses } from '../puzzles/puzzle-run.js';
import { routeHash, type Page } from '../router.js';
import { listGames, listLessonProgress, listPuzzleAttempts, listRatingHistory, loadRating } from '../storage/database.js';
import type { StoredGame } from '../storage/storage-schema.js';
import { h } from '../ui/dom.js';

const DAY_MONTH = new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'numeric' });
/** Weeks shown; older weeks matter less for what to practise now. */
const WEEKS_SHOWN = 8;

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Counting the habits of games that have none yet: waiting for the player to start it (the engine is not loaded), running, or failed. */
type CountState = 'waiting' | 'running' | 'failed';

function countLine(missing: number, state: CountState, start: () => void): HTMLElement | null {
  if (!missing) return null;
  const button = (label: string): HTMLElement => h('button', { class: 'button small', type: 'button', 'data-action': 'count-habits', onclick: start }, label);
  if (state === 'running') return h('p', { class: 'muted small', 'aria-live': 'polite', 'data-testid': 'habits-pending' }, `Thầy đang xem lại ${missing} ván để đếm lỗi…`);
  return h(
    'div',
    { class: 'actions', 'data-testid': 'habits-pending' },
    h('p', { class: state === 'failed' ? 'error small' : 'muted small' }, state === 'failed' ? `Chưa đếm được lỗi của ${missing} ván.` : `${missing} ván chưa được đếm lỗi. Thầy cần máy cờ (tải khoảng 50 MB lần đầu) để xem lại.`),
    button(state === 'failed' ? 'Thử lại' : `Tính thói quen cho ${missing} ván`),
  );
}

/** The weekly habits card: what is left to count, the chart, then one line per week. */
function habitsCard(games: readonly StoredGame[], missing: number, state: CountState, start: () => void): HTMLElement {
  const weeks = weeklyHabits(games).slice(0, WEEKS_SHOWN);
  return h(
    'section',
    { class: 'card', 'data-testid': 'habits-card' },
    h('h2', {}, 'Thói quen theo tuần'),
    h('p', { class: 'muted small' }, 'Số nước đi mắc mỗi lỗi trong các ván đã chơi, theo tuần.'),
    countLine(missing, state, start),
    weeks.length ? habitChart(weeks) : null,
    weeks.length
      ? h(
          'ul',
          { class: 'history', 'data-testid': 'weekly-habits' },
          ...weeks.map((week) => {
            const end = new Date(week.start.getFullYear(), week.start.getMonth(), week.start.getDate() + 6);
            return h(
              'li',
              { class: 'history-item' },
              h('strong', {}, `Tuần ${DAY_MONTH.format(week.start)} đến ${DAY_MONTH.format(end)} · ${week.games} ván`),
              week.counts.length
                ? h('span', { class: 'small' }, week.counts.map(({ kind, count }) => `${capitalized(HABITS[kind].name)}: ${count} lần`).join('. '))
                : h('span', { class: 'muted small' }, 'Không có lỗi nào.'),
            );
          }),
        )
      : h('p', { class: 'muted' }, games.length ? 'Các ván đã chơi chưa được đếm lỗi.' : 'Chưa có ván nào. Chơi một ván để thầy đếm các lỗi hay gặp.'),
  );
}

export const progressPage: Page = {
  route: 'progress',
  title: 'Tiến độ',
  nav: { label: 'Tiến độ', icon: '↗', order: 40 },
  async render(root, { signal }) {
    const [rating, history, games, attempts, progress, lessons] = await Promise.all([
      loadRating(),
      listRatingHistory(),
      listGames(),
      listPuzzleAttempts(),
      listLessonProgress(),
      loadLessons(),
    ]);
    if (signal.aborted) return; // also keeps the habit counting below from starting
    const level = suggestBotLevel(rating.rating);
    const statuses = puzzleStatuses(attempts);
    const ids = new Set(lessons.map((l) => l.id));
    const lessonStates = progress.filter((p) => ids.has(p.lessonId)).map((p) => lessonStatus(p));
    let counted = [...games];
    let missing = games.filter((game) => storedHabits(game) === null);
    const ratedGames = history.filter((e) => e.source === 'game').length;

    // Counting needs the engine. When it is loaded, counting starts at once; otherwise the player starts it, so opening Progress never downloads the engine by itself.
    let state: CountState = engineStatus().state === 'ready' ? 'running' : 'waiting';
    const redraw = (): void => {
      const next = habitsCard(counted, missing.length, state, start);
      habits.replaceWith(next);
      habits = next;
    };
    const count = async (): Promise<void> => {
      try {
        const analysis = await whenEngineReady();
        for (const game of [...missing]) {
          if (signal.aborted) return;
          const done: StoredGame = { ...game, habits: await storeGameHabits(game, analysis, signal) };
          counted = counted.map((g) => (g.id === done.id ? done : g));
          missing = missing.filter((g) => g.id !== done.id);
          redraw();
        }
      } catch (error) {
        if (signal.aborted) return;
        console.error('Counting habits failed', error);
        state = 'failed';
        redraw();
      }
    };
    function start(): void {
      if (state === 'running') return;
      state = 'running';
      redraw();
      void count();
    }
    let habits = habitsCard(counted, missing.length, state, start);
    root.append(
      h(
        'section',
        { class: 'card stats' },
        h(
          'div',
          { class: 'stat' },
          h('span', { class: 'stat-label' }, 'Điểm hiện tại'),
          h('span', { class: 'stat-value', 'data-testid': 'progress-rating' }, `${Math.round(rating.rating)} ± ${Math.round(rating.rd)}`),
          h('span', { class: 'muted small' }, 'Số sau dấu ± là độ chênh có thể có; càng chơi nhiều càng nhỏ.'),
        ),
        h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, 'Cấp máy gợi ý'), h('span', { class: 'stat-value' }, `Cấp ${level.id}`), h('span', { class: 'muted small' }, level.name)),
      ),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Điểm theo thời gian'),
        history.length
          ? h(
              'div',
              {},
              ratingChart(history),
              h('p', { class: 'chart-legend muted small' }, h('span', { class: 'legend-game' }, '●'), ` Ván Thi đấu (${ratedGames})  `, h('span', { class: 'legend-puzzle' }, '■'), ` Bài tập (${history.length - ratedGames})`),
            )
          : h('p', { class: 'muted' }, 'Chưa có ván Thi đấu hay bài tập nào được tính điểm.'),
      ),
      habits,
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Bài tập và bài học'),
        h('p', { 'data-testid': 'puzzle-totals' }, `Bài tập: đã thử ${statuses.size} bài, tự giải được ${[...statuses.values()].filter((s) => s === 'solved').length} bài, tổng ${attempts.length} lần thử.`),
        h('p', { 'data-testid': 'lesson-totals' }, `Bài học: xong ${lessonStates.filter((s) => s === 'done').length}/${lessons.length} bài, đang học ${lessonStates.filter((s) => s === 'in-progress').length} bài.`),
      ),
      h('a', { class: 'button block', href: routeHash('history'), 'data-action': 'history' }, `Lịch sử ván cờ (${games.length} ván)`),
    );
    if (missing.length && state === 'running') void count();
  },
};
