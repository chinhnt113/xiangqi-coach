// Progress: current rating with its uncertainty, the suggested bot level, the rating chart (Rated games and puzzles), habits per week from every finished game (chart and text), puzzle and lesson totals, and the way into the game history.
//
// A game whose habit counts are missing (a Rated game whose review did not finish before the page closed, or a game from before counts were stored) is reviewed here in the background, one game at a time, while the page stays open.

import { HABITS } from '../../src/coach/index.js';
import { suggestBotLevel } from '../../src/rating/glicko2.js';
import { loadLessons } from '../content/content-data.js';
import { whenEngineReady } from '../engine/engine-service.js';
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

/** The weekly habits card: chart, then one line per week. `pending` games still have their habits counted. */
function habitsCard(games: readonly StoredGame[], pending: number): HTMLElement {
  const weeks = weeklyHabits(games).slice(0, WEEKS_SHOWN);
  return h(
    'section',
    { class: 'card', 'data-testid': 'habits-card' },
    h('h2', {}, 'Thói quen theo tuần'),
    h('p', { class: 'muted small' }, 'Số nước đi mắc mỗi lỗi trong các ván đã chơi, theo tuần.'),
    pending ? h('p', { class: 'muted small', 'aria-live': 'polite', 'data-testid': 'habits-pending' }, `Thầy đang xem lại ${pending} ván để đếm lỗi…`) : null,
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
      : h('p', { class: 'muted' }, pending ? 'Chưa đếm xong.' : 'Chưa có ván nào. Chơi một ván để thầy đếm các lỗi hay gặp.'),
  );
}

/** Counts the habits of `games` one by one and calls `onGame` after each; stops between games once `signal` aborts. */
async function countMissingHabits(games: readonly StoredGame[], signal: AbortSignal, onGame: (game: StoredGame) => void): Promise<void> {
  const analysis = await whenEngineReady();
  for (const game of games) {
    if (signal.aborted) return;
    onGame({ ...game, habits: await storeGameHabits(game, analysis) });
  }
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

    let habits = habitsCard(counted, missing.length);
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
    if (missing.length) {
      countMissingHabits(missing, signal, (done) => {
        counted = counted.map((game) => (game.id === done.id ? done : game));
        missing = missing.filter((game) => game.id !== done.id);
        const next = habitsCard(counted, missing.length);
        habits.replaceWith(next);
        habits = next;
      }).catch((error: unknown) => {
        if (signal.aborted) return;
        console.error('Counting habits failed', error);
        const next = habitsCard(counted, 0);
        habits.replaceWith(next);
        habits = next;
      });
    }
  },
};
