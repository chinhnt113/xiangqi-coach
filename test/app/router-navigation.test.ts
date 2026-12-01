// Router navigation in a fake browser: per-visit containers and the leave guard's history handling.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLeaveGuard, startRouter, type Page } from '../../app/router.js';

const BASE = 'https://example.test/app/';

class FakeElement {
  children: unknown[] = [];
  className = '';
  textContent = '';
  replaceChildren(...children: unknown[]): void {
    this.children = children;
  }
  append(...children: unknown[]): void {
    this.children.push(...children);
  }
}

/** A browser with one tab: a history of entries, hash URLs and hashchange listeners. */
function fakeBrowser(hash: string) {
  const entries: { url: string; state: unknown }[] = [{ url: BASE + hash, state: null }];
  let index = 0;
  const listeners: (() => void)[] = [];
  const fire = (): void => listeners.forEach((listener) => listener());
  const current = () => entries[index] ?? { url: BASE, state: null };
  vi.stubGlobal('location', {
    get href() {
      return current().url;
    },
    get hash() {
      return new URL(current().url).hash;
    },
  });
  const go = (delta: number): void => {
    index += delta;
    setTimeout(fire, 0);
  };
  vi.stubGlobal('history', {
    get state() {
      return current().state;
    },
    replaceState(state: unknown, _title: string, url?: string) {
      entries[index] = { url: url === undefined ? current().url : new URL(url, current().url).href, state };
    },
    back: () => go(-1),
    go,
  });
  vi.stubGlobal('window', { addEventListener: (_type: string, listener: () => void) => listeners.push(listener) });
  const clickListeners: ((event: { target: unknown }) => void)[] = [];
  vi.stubGlobal('document', { createElement: () => new FakeElement(), title: '', addEventListener: (_type: string, listener: (event: { target: unknown }) => void) => clickListeners.push(listener) });
  // The router only asks a click target whether it sits in a hash link.
  class FakeLink {
    closest(): FakeLink {
      return this;
    }
  }
  vi.stubGlobal('Element', FakeLink);
  return {
    /** A link tap: a new entry on top of the current one. */
    tap(to: string) {
      clickListeners.forEach((listener) => listener({ target: new FakeLink() }));
      entries.splice(index + 1);
      entries.push({ url: BASE + to, state: null });
      index += 1;
      fire();
    },
    /** The Back button. */
    back() {
      index -= 1;
      fire();
    },
    urls: () => entries.map((entry) => entry.url.slice(BASE.length)),
    forgetState: (at: number) => {
      const entry = entries[at];
      if (entry) entry.state = null;
    },
    index: () => index,
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

function page(route: string, render: Page['render']): Page {
  return { route, title: route, render };
}

afterEach(() => vi.unstubAllGlobals());

describe('startRouter', () => {
  it('renders each visit into a fresh container, so a late write of a left page never reaches the next one', async () => {
    const browser = fakeBrowser('#/slow');
    let release = (): void => undefined;
    let slowSignal: AbortSignal | null = null;
    const pages = [
      page('', () => undefined),
      page('slow', async (root, { signal }) => {
        slowSignal = signal;
        await new Promise<void>((resolve) => (release = resolve));
        root.append('late slow content');
      }),
      page('fast', (root) => void root.append('fast content')),
    ];
    const root = new FakeElement();
    startRouter(pages, root as unknown as HTMLElement, () => undefined); // the fake implements the two methods the router calls
    await settle();
    browser.tap('#/fast');
    await settle();
    release();
    await settle();
    expect(slowSignal).not.toBeNull();
    expect((slowSignal as AbortSignal | null)?.aborted).toBe(true);
    expect(root.children).toHaveLength(1);
    expect((root.children[0] as FakeElement).children).toEqual(['fast content']);
  });

  it('shows a fixed Vietnamese sentence when a page fails, never the raw error', async () => {
    fakeBrowser('#/broken');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const root = new FakeElement();
    startRouter([page('', () => undefined), page('broken', () => Promise.reject(new Error('rnbakabnr/9/1c5c1 failed')))], root as unknown as HTMLElement, () => undefined);
    await settle();
    const container = root.children[0] as FakeElement;
    expect((container.children[0] as FakeElement).textContent).toBe('Không mở được trang này. Hãy tải lại trang.');
  });

  describe('when the leave guard says no', () => {
    const setup = async (startHash = '#/') => {
      const browser = fakeBrowser(startHash);
      let renders = 0;
      const unguard: (() => void)[] = [];
      const pages = [
        page('', () => undefined),
        page('play', () => {
          renders += 1;
          unguard.push(setLeaveGuard(() => false));
          return () => unguard.forEach((remove) => remove());
        }),
        page('puzzles', () => undefined),
      ];
      startRouter(pages, new FakeElement() as unknown as HTMLElement, () => undefined);
      await settle();
      browser.tap('#/play');
      await settle();
      return { browser, renders: () => renders, release: () => unguard.forEach((remove) => remove()) };
    };

    it('returns to the page after Back without rewriting any history entry', async () => {
      const { browser, renders, release } = await setup();
      browser.back();
      await settle();
      expect(browser.urls()).toEqual(['#/', '#/play']);
      expect(browser.index()).toBe(1);
      expect(renders()).toBe(1);
      release();
    });

    it('returns to the page after Back onto an entry an older version left without an index', async () => {
      const browser = fakeBrowser('#/');
      let renders = 0;
      const release: (() => void)[] = [];
      startRouter(
        [page('', () => undefined), page('play', () => {
          renders += 1;
          release.push(setLeaveGuard(() => false));
        })],
        new FakeElement() as unknown as HTMLElement,
        () => undefined,
      );
      await settle();
      browser.tap('#/play');
      await settle();
      browser.forgetState(0); // the home entry as an older version left it
      browser.back();
      await settle();
      expect(browser.index()).toBe(1);
      expect(renders).toBe(1);
      release.forEach((remove) => remove());
    });

    it('returns to the page after a link tap, leaving one entry per page', async () => {
      const { browser, renders, release } = await setup();
      browser.tap('#/puzzles');
      await settle();
      expect(browser.index()).toBe(1);
      expect(browser.urls().slice(0, 2)).toEqual(['#/', '#/play']);
      expect(renders()).toBe(1);
      release();
    });
  });
});
