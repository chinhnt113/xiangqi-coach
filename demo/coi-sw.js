/* Service worker that adds the cross-origin isolation headers to every
 * response. Hosts like GitHub Pages cannot set COOP/COEP, but the threaded
 * WASM engine needs SharedArrayBuffer, which needs a cross-origin isolated
 * page. Hosts that send real headers, like demo/serve.py, do not need it. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const request = event.request;
  // Chrome throws on this combination; let the browser handle it.
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;

  event.respondWith(
    fetch(request).then((response) => {
      if (response.status === 0) return response; // opaque, headers unreadable
      const headers = new Headers(response.headers);
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
      headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }),
  );
});
