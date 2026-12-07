/* Service worker of the app. Two jobs:
 * 1. Cross-origin isolation: adds COOP/COEP to every same-origin response, because the threaded Pikafish WASM build needs SharedArrayBuffer and GitHub Pages cannot send those headers (same logic as demo/coi-sw.js).
 * 2. Offline play: precaches the app shell (with the puzzle and lesson data) on install and caches the engine files (about 52 MB with the net) the first time the page fetches them. Both caches are cache-first; a new build changes this file's version strings, which installs a new worker that drops the old caches.
 * scripts/build-app.mjs replaces the four placeholders below. Paths are relative to the worker's scope, so the app works at / and under /xiangqi-coach/. */

const SHELL_VERSION = 'af10a62d51f7';
const ENGINE_VERSION = '3f4b077e6702';
const SHELL_FILES = ["index.html","app.js","styles.css","manifest.webmanifest","pikafish-worker.js","LICENSE.txt","data/puzzles.json","data/lessons.json","data/puzzle-sources.txt","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","icons/icon.svg"];
const ENGINE_FILES = ["engine/pikafish.js","engine/pikafish.wasm","engine/net-manifest.json","engine/pikafish.nnue.part-a","engine/pikafish.nnue.part-b","engine/pikafish.nnue.part-c","engine/ffish.wasm","engine/COPYING.txt"];

const SHELL_CACHE = `shell-${SHELL_VERSION}`;
const ENGINE_CACHE = `engine-${ENGINE_VERSION}`;
const scope = new URL(self.registration.scope);
const toUrl = (path) => new URL(path, scope).href;
const shellUrls = new Set(SHELL_FILES.map(toUrl));
const engineUrls = new Set(ENGINE_FILES.map(toUrl));
const indexUrl = toUrl('index.html');

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES.map((path) => new Request(toUrl(path), { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== SHELL_CACHE && name !== ENGINE_CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

function isolated(response) {
  if (response.status === 0) return response; // opaque, headers unreadable
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Cache-first: answer from `cacheName`, or fetch, store a copy of a good answer and return it. `bypassHttpCache` fetches past the browser's HTTP cache, so a new cache version never stores a file the HTTP cache kept from the previous deploy. */
async function cacheFirst(event, cacheName, key, bypassHttpCache = false) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(key);
  if (hit) return isolated(hit);
  const response = await fetch(bypassHttpCache ? new Request(event.request, { cache: 'reload' }) : event.request);
  if (response.ok) event.waitUntil(cache.put(key, response.clone()).catch((error) => console.warn('cache put failed', key, error)));
  return isolated(response);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  // Chrome throws on this combination; let the browser handle it.
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;
  url.search = '';
  url.hash = '';
  const key = url.href;

  if (request.method === 'GET' && request.mode === 'navigate' && (key === scope.href || key === indexUrl)) {
    event.respondWith(cacheFirst(event, SHELL_CACHE, indexUrl));
  } else if (request.method === 'GET' && shellUrls.has(key)) {
    event.respondWith(cacheFirst(event, SHELL_CACHE, key));
  } else if (request.method === 'GET' && engineUrls.has(key)) {
    // GitHub Pages sends max-age=600: without the bypass, an engine file fetched just before a deploy could be stored under the new version next to newer files it does not match.
    event.respondWith(cacheFirst(event, ENGINE_CACHE, key, true));
  } else {
    event.respondWith(fetch(request).then(isolated));
  }
});
