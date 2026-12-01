// Progress: current rating with its uncertainty, the suggested bot level, the rating chart (Rated games and puzzles), habits per week from reviewed games, puzzle and lesson totals, and the way into the game history.

import { HABITS } from '../../src/coach/index.js';
import { suggestBotLevel } from '../../src/rating/glicko2.js';
import { loadLessons } from '../content/content-data.js';
import { lessonStatus } from '../lessons/lesson-steps.js';
import { ratingChart } from '../progress/rating-chart.js';
import { weeklyHabits } from '../progress/weekly-habits.js';
import { puzzleStatuses } from '../puzzles/puzzle-run.js';
import { routeHash, type Page } from '../router.js';
import { listGames, listLessonProgress, listPuzzleAttempts, listRatingHistory, loadRating } from '../storage/database.js';
import { h } from '../ui/dom.js';

const DAY_MONTH = new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'numeric' });
/** Weeks shown; older weeks matter less for what to practise now. */
const WEEKS_SHOWN = 8;

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const progressPage: Page = {
  route: 'progress',
  title: 'Tiến độ',
  nav: { label: 'Tiến độ', icon: '↗', order: 40 },
  async render(root) {
    const [rating, history, games, attempts, progress, lessons] = await Promise.all([
      loadRating(),
      listRatingHistory(),
      listGames(),
      listPuzzleAttempts(),
      listLessonProgress(),
      loadLessons(),
    ]);
    const level = suggestBotLevel(rating.rating);
    const statuses = puzzleStatuses(attempts);
    const ids = new Set(lessons.map((l) => l.id));
    const lessonStates = progress.filter((p) => ids.has(p.lessonId)).map((p) => lessonStatus(p));
    const weeks = weeklyHabits(games).slice(0, WEEKS_SHOWN);
    const ratedGames = history.filter((e) => e.source === 'game').length;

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
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Thói quen theo tuần'),
        h('p', { class: 'muted small' }, 'Các lỗi lặp lại trong những ván đã xem lại.'),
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
                    : h('span', { class: 'muted small' }, 'Không có lỗi nào lặp lại.'),
                );
              }),
            )
          : h('p', { class: 'muted' }, 'Chưa có ván nào được xem lại. Mở một ván trong Lịch sử để thầy xem lại.'),
      ),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Bài tập và bài học'),
        h('p', { 'data-testid': 'puzzle-totals' }, `Bài tập: đã thử ${statuses.size} bài, tự giải được ${[...statuses.values()].filter((s) => s === 'solved').length} bài, tổng ${attempts.length} lần thử.`),
        h('p', { 'data-testid': 'lesson-totals' }, `Bài học: xong ${lessonStates.filter((s) => s === 'done').length}/${lessons.length} bài, đang học ${lessonStates.filter((s) => s === 'in-progress').length} bài.`),
      ),
      h('a', { class: 'button block', href: routeHash('history'), 'data-action': 'history' }, `Lịch sử ván cờ (${games.length} ván)`),
    );
  },
};
