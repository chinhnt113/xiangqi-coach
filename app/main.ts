// App entry: builds the shell (header, storage notice, page area, bottom nav), records a Rated game a closed page left in progress, registers the pages and starts the router. Bundled by scripts/build-app.mjs into dist/app.js.
//
// To add a page: write app/pages/<name>-page.ts exporting a Page (see router.ts) and add it to PAGES. Pages with a `nav` entry appear in the bottom bar.

import { whenEngineReady } from './engine/engine-service.js';
import { onRecoveryNotice, recoverRatedGames } from './play/rated-game-recovery.js';
import { historyPage } from './pages/history-page.js';
import { homePage } from './pages/home-page.js';
import { lessonsPage } from './pages/lessons-page.js';
import { playPage } from './pages/play-page.js';
import { progressPage } from './pages/progress-page.js';
import { puzzlesPage } from './pages/puzzles-page.js';
import { reviewPage } from './pages/review-page.js';
import { settingsPage } from './pages/settings-page.js';
import { navPages, routeHash, startRouter, type Page } from './router.js';
import { onStorageBlocked } from './storage/database.js';
import { installTestHook } from './test-hook.js';
import { h } from './ui/dom.js';

// Five nav entries fit a 375 px phone; history and review open from Progress.
const PAGES: readonly Page[] = [homePage, playPage, puzzlesPage, lessonsPage, progressPage, reviewPage, historyPage, settingsPage];

const BLOCKED_TEXT = 'Ứng dụng đang mở ở một thẻ hoặc cửa sổ khác bằng phiên bản cũ. Hãy đóng các thẻ khác của ứng dụng; trang này sẽ tiếp tục ngay khi chúng đóng.';

function shell(): { main: HTMLElement; nav: HTMLElement } {
  const main = h('main', { id: 'main', class: 'page' });
  // Shown while the database upgrade waits for another tab that still has the old version open.
  const blocked = h('p', { class: 'notice-banner', role: 'alert', hidden: true }, BLOCKED_TEXT);
  onStorageBlocked((isBlocked) => (blocked.hidden = !isBlocked));
  // Shown over whatever page opens first when a Rated game a closed page left in progress was recorded.
  const recoveredText = h('span', {});
  const recovered = h(
    'div',
    { class: 'notice-banner recovered', role: 'status', hidden: true, 'data-testid': 'recovered-game' },
    recoveredText,
    h('button', { class: 'button small', type: 'button', onclick: () => (recovered.hidden = true) }, 'Đã hiểu'),
  );
  onRecoveryNotice((text) => {
    recoveredText.textContent = recovered.hidden ? text : `${recoveredText.textContent ?? ''} ${text}`;
    recovered.hidden = false;
  });
  const nav = h('nav', { class: 'bottom-nav', 'aria-label': 'Điều hướng chính' });
  const header = h(
    'header',
    { class: 'top-bar' },
    h('a', { class: 'brand', href: routeHash('') }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }, '帥'), 'Học cờ tướng'),
    h('a', { class: 'icon-link', href: routeHash('settings'), 'aria-label': 'Cài đặt' }, '⚙'),
  );
  document.body.replaceChildren(header, blocked, recovered, main, nav);
  return { main, nav };
}

async function main(): Promise<void> {
  const { main, nav } = shell();
  const links = navPages(PAGES).map((page) => {
    const link = h('a', { href: routeHash(page.route), class: 'nav-item' }, h('span', { class: 'nav-icon', 'aria-hidden': 'true' }, page.nav?.icon ?? ''), h('span', {}, page.nav?.label ?? page.title));
    nav.append(link);
    return { page, link };
  });
  // Before the first page reads the rating, so it shows the rating after the recovered game.
  await recoverRatedGames().catch((error: unknown) => console.error('Recording the Rated games left in progress failed', error));
  startRouter(PAGES, main, (_route, page) => {
    for (const { page: target, link } of links) {
      if (target === page || target.route === page.navParent) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    window.scrollTo(0, 0);
  });
  // Start the 50 MB download early so the engine is often ready by the time the player opens Play. Not isolated yet means index.html is about to reload through the service worker.
  if (self.crossOriginIsolated) whenEngineReady().catch((error: unknown) => console.warn('Engine load failed', error));
  if (new URLSearchParams(location.search).has('test')) installTestHook();
}

void main();
