// Home: current rating, the suggested bot level, a way into a game and links to puzzles, lessons, progress and history.

import { suggestBotLevel } from '../../src/rating/glicko2.js';
import type { Page } from '../router.js';
import { routeHash } from '../router.js';
import { takeRecoveryNotice } from '../play/rated-game-recovery.js';
import { listGames, loadRating } from '../storage/database.js';
import { h } from '../ui/dom.js';

export const homePage: Page = {
  route: '',
  title: 'Trang chủ',
  nav: { label: 'Trang chủ', icon: '⌂', order: 0 },
  async render(root, { signal }) {
    const [rating, games] = await Promise.all([loadRating(), listGames()]);
    if (signal.aborted) return; // keeps the one-time notice for the next visit
    const level = suggestBotLevel(rating.rating);
    const provisional = rating.rd > 150;
    const recovered = takeRecoveryNotice();
    if (recovered) root.append(h('section', { class: 'card notice', role: 'status', 'data-testid': 'recovered-game' }, h('p', {}, recovered)));
    root.append(
      h(
        'section',
        { class: 'card hero' },
        h('h1', {}, 'Học cờ tướng cùng thầy'),
        h('p', { class: 'muted' }, 'Chơi với máy, thầy chỉ cho bạn vì sao một nước hay hay dở, để lần sau bạn tự tìm ra.'),
      ),
      h(
        'section',
        { class: 'card stats' },
        h(
          'div',
          { class: 'stat' },
          h('span', { class: 'stat-label' }, 'Điểm của bạn'),
          h('span', { class: 'stat-value', 'data-testid': 'rating' }, String(Math.round(rating.rating))),
          h('span', { class: 'muted small' }, provisional ? 'Điểm tạm tính, chơi thêm ván Thi đấu để chính xác hơn.' : `Sai số ± ${Math.round(rating.rd)}`),
        ),
        h(
          'div',
          { class: 'stat' },
          h('span', { class: 'stat-label' }, 'Cấp máy gợi ý'),
          h('span', { class: 'stat-value' }, `Cấp ${level.id}`),
          h('span', { class: 'muted small' }, level.name),
        ),
      ),
      h('a', { class: 'button primary block', href: routeHash('play') }, 'Chơi ngay'),
      h(
        'div',
        { class: 'home-links' },
        h('a', { class: 'button', href: routeHash('puzzles'), 'data-action': 'home-puzzles' }, 'Giải bài tập'),
        h('a', { class: 'button', href: routeHash('lessons'), 'data-action': 'home-lessons' }, 'Học bài'),
        h('a', { class: 'button', href: routeHash('progress'), 'data-action': 'home-progress' }, 'Xem tiến độ'),
        h('a', { class: 'button', href: routeHash('history') }, 'Lịch sử ván'),
      ),
      h('p', { class: 'muted small center' }, games.length ? `Bạn đã chơi ${games.length} ván.` : 'Bạn chưa chơi ván nào.'),
    );
  },
};
