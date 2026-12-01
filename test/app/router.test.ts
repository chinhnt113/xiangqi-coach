import { describe, expect, it } from 'vitest';
import { findPage, navPages, parseHash, routeHash, type Page } from '../../app/router.js';

const page = (route: string, order?: number): Page => ({
  route,
  title: route,
  ...(order === undefined ? {} : { nav: { label: route, icon: '', order } }),
  render: () => undefined,
});

describe('hash routes', () => {
  it('parses the route name and decoded params', () => {
    expect(parseHash('')).toEqual({ name: '', params: [] });
    expect(parseHash('#/')).toEqual({ name: '', params: [] });
    expect(parseHash('#/play')).toEqual({ name: 'play', params: [] });
    expect(parseHash('#/review/abc%20d')).toEqual({ name: 'review', params: ['abc d'] });
    expect(parseHash('#review/x/')).toEqual({ name: 'review', params: ['x'] });
    expect(parseHash('#/review/%E0%A4%A')).toEqual({ name: 'review', params: ['%E0%A4%A'] });
  });

  it('builds hashes that parse back', () => {
    expect(routeHash('')).toBe('#/');
    expect(routeHash('review', 'a/b c')).toBe('#/review/a%2Fb%20c');
    expect(parseHash(routeHash('review', 'a/b c'))).toEqual({ name: 'review', params: ['a/b c'] });
  });

  it('falls back to home for unknown routes and orders the nav', () => {
    const pages = [page('history', 90), page('', 0), page('review'), page('play', 10)];
    expect(findPage(pages, parseHash('#/nope'))?.route).toBe('');
    expect(findPage(pages, parseHash('#/review/1'))?.route).toBe('review');
    expect(navPages(pages).map((p) => p.route)).toEqual(['', 'play', 'history']);
  });
});
