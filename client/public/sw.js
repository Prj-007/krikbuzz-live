// Makes the app open without a network. The scorecard itself is saved by the page
// (see useMatch.js); this file only keeps the page, scripts, styles and fonts.
const CACHE = 'krikbuzz-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const page = await fetch('/', { cache: 'no-cache' });
      const html = await page.clone().text();
      await cache.put('/', page);
      await cache.addAll(html.match(/\/assets\/[^"]+/g) ?? []);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api')) return;

  if (request.mode === 'navigate') {
    // Newest version when online, saved copy when not
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(CACHE).then((c) => c.put('/', copy)));
          }
          return res;
        })
        .catch(() => caches.match('/')),
    );
  } else if (url.pathname.startsWith('/assets/')) {
    // File names change with their content, so a saved copy is never out of date
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then((res) => {
            const copy = res.clone();
            if (res.ok) event.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy)));
            return res;
          }),
      ),
    );
  }
});
