// Hash router: routes look like "#/review/<id>". Hash routes need no server rewrites, so the app works under any base path (GitHub Pages serves it at /xiangqi-coach/).
//
// A page is one module exporting a Page. main.ts registers every page in one list; the nav bar shows the pages that have a `nav` entry, ordered by `nav.order`.

import { errorText } from './ui/error-text.js';

export interface Route {
  /** First path segment: "" for home, "play", "review", ... */
  readonly name: string;
  /** Remaining segments, URI-decoded. */
  readonly params: readonly string[];
}

export interface PageContext {
  readonly params: readonly string[];
  /** Aborts once the user leaves the page. Writes to the page's container after that land in a detached node; work with side effects (saving, timers, engine searches) must check it. */
  readonly signal: AbortSignal;
}

export interface Page {
  /** Route name; "" is the home page. */
  readonly route: string;
  /** Document title suffix. */
  readonly title: string;
  /** Present when the page appears in the nav bar. */
  readonly nav?: { readonly label: string; readonly icon: string; readonly order: number };
  /** For a page without a nav entry: the route whose nav entry is marked current while it shows (history and review sit under Progress). */
  readonly navParent?: string;
  /** Fills `root`, a fresh container for this visit that is detached when the user leaves. Runs again on every visit; may return a cleanup run when the user leaves. */
  render(root: HTMLElement, context: PageContext): void | (() => void) | Promise<void | (() => void)>;
}

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#\/?/, '').split('?')[0] ?? '';
  const segments = path.split('/').filter((segment) => segment.length > 0);
  const decode = (segment: string): string => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  };
  const [name = '', ...params] = segments.map(decode);
  return { name, params };
}

export function routeHash(name: string, ...params: readonly string[]): string {
  return `#/${[name, ...params].filter((part) => part.length > 0).map(encodeURIComponent).join('/')}`;
}

/** Nav entries in display order. */
export function navPages(pages: readonly Page[]): Page[] {
  return pages.filter((page) => page.nav).sort((a, b) => (a.nav?.order ?? 0) - (b.nav?.order ?? 0));
}

/** The page for a route; unknown routes fall back to home. */
export function findPage(pages: readonly Page[], route: Route): Page | undefined {
  return pages.find((page) => page.route === route.name) ?? pages.find((page) => page.route === '');
}

type LeaveGuard = () => boolean | Promise<boolean>;
let leaveGuard: LeaveGuard | null = null;

/**
 * Lets the current page veto leaving it: `guard` runs before the next route renders and returns false to stay (the URL is put back). A promise delays the next page until it resolves, so work the guard starts (saving a game) is done before that page reads storage. Returns the function that removes the guard; pages remove it in their cleanup.
 */
export function setLeaveGuard(guard: LeaveGuard): () => void {
  leaveGuard = guard;
  return () => {
    if (leaveGuard === guard) leaveGuard = null;
  };
}

/** History entry state the router keeps: the entry's position, so a cancelled Back can return to the page still on screen. */
interface EntryState {
  readonly routerIndex: number;
}

function entryIndex(state: unknown): number | null {
  const index = (state as Partial<EntryState> | null)?.routerIndex;
  return typeof index === 'number' ? index : null;
}

/** A hashchange this soon after a tap on a hash link comes from that link. */
const LINK_NAVIGATION_MS = 1000;

/**
 * Starts routing: renders the page for the current hash into `root` and again on every hash change.
 *
 * Every navigation renders into a fresh container that replaces the previous one, so a page that is still awaiting storage or a fetch when the user leaves writes into a detached node, never into the next page. Pages still check `signal` before work with side effects, such as saving.
 */
export function startRouter(pages: readonly Page[], root: HTMLElement, onNavigate: (route: Route, page: Page) => void): void {
  let controller: AbortController | null = null;
  let cleanup: (() => void) | void = undefined;
  let shownUrl = location.href;
  // Entries the router has shown carry their index; a new entry (a link tap) has none until it is shown.
  let shownIndex = entryIndex(history.state) ?? 0;
  if (entryIndex(history.state) === null) history.replaceState({ ...(history.state as object | null), routerIndex: shownIndex }, '');

  // An entry without an index is new, from a link tap, or one the router never showed (left by an older version of the app). Taps on hash links tell the two apart.
  let linkTappedAt = -Infinity;
  document.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('a[href^="#"]')) linkTappedAt = Date.now();
  }, true);

  /** Puts the browser back on the entry of the page on screen after the leave guard said no. */
  const restoreShownEntry = (pushed: boolean): void => {
    const target = entryIndex(history.state);
    if (target === null) {
      if (pushed) history.back(); // a new entry was pushed on top of the shown one
      else history.go(1); // Back onto an entry an older version left without an index
    } else if (target !== shownIndex) history.go(shownIndex - target); // Back or Forward over one or more entries
  };

  const show = async (): Promise<void> => {
    const target = location.href;
    const pushed = Date.now() - linkTappedAt < LINK_NAVIGATION_MS;
    linkTappedAt = -Infinity;
    // Returning to the page on screen (after a cancelled navigation) renders nothing.
    if (target === shownUrl && controller) return;
    if (leaveGuard) {
      if (!(await leaveGuard())) {
        if (location.href === target) restoreShownEntry(pushed);
        return;
      }
      if (location.href !== target) return; // a newer navigation renders instead
    }
    shownUrl = target;
    shownIndex = entryIndex(history.state) ?? shownIndex + 1;
    if (entryIndex(history.state) === null) history.replaceState({ ...(history.state as object | null), routerIndex: shownIndex }, '');
    controller?.abort();
    if (cleanup) cleanup();
    cleanup = undefined;
    const current = new AbortController();
    controller = current;
    const route = parseHash(location.hash);
    const page = findPage(pages, route);
    if (!page) return;
    const container = document.createElement('div');
    container.className = 'page-view';
    root.replaceChildren(container);
    document.title = page.route === '' ? 'Học cờ tướng' : `${page.title} · Học cờ tướng`;
    onNavigate(route, page);
    try {
      const result = await page.render(container, { params: route.params, signal: current.signal });
      if (current.signal.aborted) {
        if (result) result();
      } else {
        cleanup = result;
      }
    } catch (error) {
      if (current.signal.aborted) return;
      const message = document.createElement('p');
      message.className = 'error';
      message.textContent = errorText(error, 'Không mở được trang này. Hãy tải lại trang.');
      container.append(message);
    }
  };
  window.addEventListener('hashchange', () => void show());
  void show();
}
