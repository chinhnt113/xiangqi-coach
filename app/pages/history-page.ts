// History: every finished game, newest first; each opens its review.

import { botLevel } from '../../src/bot/bot-levels.js';
import { routeHash, type Page } from '../router.js';
import { listGames } from '../storage/database.js';
import { h } from '../ui/dom.js';
import { formatDate, MODE_LABEL, OUTCOME_LABEL, outcomeFor, REASON_LABEL, SIDE_LABEL, signedDelta } from '../ui/vietnamese-labels.js';

export const historyPage: Page = {
  route: 'history',
  title: 'Lịch sử',
  nav: { label: 'Lịch sử', icon: '☰', order: 90 },
  async render(root) {
    const games = await listGames();
    const card = h('section', { class: 'card' }, h('h1', {}, 'Lịch sử ván cờ'));
    root.append(card);
    if (!games.length) {
      card.append(h('p', { class: 'muted' }, 'Chưa có ván nào.'), h('a', { class: 'button primary', href: routeHash('play') }, 'Chơi ván đầu tiên'));
      return;
    }
    card.append(
      h(
        'ul',
        { class: 'history', 'data-testid': 'history' },
        ...games.map((game) => {
          const outcome = outcomeFor(game.result, game.side);
          const change = game.ratingChange ? ` · ${signedDelta(game.ratingChange.after - game.ratingChange.before)} điểm` : '';
          return h(
            'li',
            {},
            h(
              'a',
              { class: `history-item outcome-${outcome}`, href: routeHash('review', game.id) },
              h('strong', {}, `${OUTCOME_LABEL[outcome]} (${REASON_LABEL[game.reason]})`),
              h('span', { class: 'muted small' }, `${formatDate(game.date)} · ${SIDE_LABEL[game.side]} · Cấp ${game.level} ${botLevel(game.level).name} · ${MODE_LABEL[game.mode]} · ${Math.ceil(game.moves.length / 2)} nước${change}${game.review ? ' · đã xem lại' : ''}`),
            ),
          );
        }),
      ),
    );
  },
};
