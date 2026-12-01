// Hash router: routes look like "#/review/<id>". Hash routes need no server rewrites, so the app works under any base path (GitHub Pages serves it at /xiangqi-coach/).
//
// A page is one module exporting a Page. main.ts registers every page in one list; the nav bar shows the pages that have a `nav` entry, ordered by `nav.order`.

export interface Route {
  /** First path segment: "" for home, "play", "review", ... */
  readonly name: string;
  /** Remaining segments, URI-decoded. */
  readonly params: readonly string[];
}

export interface PageContext {
  readonly params: readonly string[];
  /** Becomes true once the user leaves the page; async work should stop updating the DOM then. */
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
  /** Fills `root`. Runs again on every visit; may return a cleanup run when the user leaves. */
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

/** Starts routing: renders the page for the current hash into `root` and again on every hash change. */
export function startRouter(pages: readonly Page[], root: HTMLElement, onNavigate: (route: Route, page: Page) => void): void {
  let controller: AbortController | null = null;
  let cleanup: (() => void) | void = undefined;
  let shownUrl = location.href;

  const show = async (): Promise<void> => {
    const target = location.href;
    if (leaveGuard) {
      if (!(await leaveGuard())) {
        history.replaceState(history.state, '', shownUrl);
        return;
      }
      if (location.href !== target) return; // a newer navigation renders instead
    }
    shownUrl = target;
    controller?.abort();
    if (cleanup) cleanup();
    cleanup = undefined;
    const current = new AbortController();
    controller = current;
    const route = parseHash(location.hash);
    const page = findPage(pages, route);
    if (!page) return;
    root.replaceChildren();
    document.title = page.route === '' ? 'Học cờ tướng' : `${page.title} · Học cờ tướng`;
    onNavigate(route, page);
    try {
      const result = await page.render(root, { params: route.params, signal: current.signal });
      if (current.signal.aborted) {
        if (result) result();
      } else {
        cleanup = result;
      }
    } catch (error) {
      if (current.signal.aborted) return;
      console.error(error);
      const message = document.createElement('p');
      message.className = 'error';
      message.textContent = `Có lỗi khi mở trang: ${error instanceof Error ? error.message : String(error)}`;
      root.append(message);
    }
  };
  window.addEventListener('hashchange', () => void show());
  void show();
}
