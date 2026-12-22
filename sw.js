// Keeps the page itself available offline. Forecast and weather requests are never
// cached here, so old data can't pass for new. Network first, so a
// fix reaches everyone on the next visit; the saved copy is for no or slow signal.
const VERSION = 'bp-1';
const FILES = ['./', 'index.html', 'css/brand.css', 'css/app.css', 'js/theme.js', 'js/app.js', 'js/verdict.js', 'js/timeline.js', 'js/forecast.js', 'js/weather.js', 'js/charts.js',
  'fonts/archivo-latin-wght-normal.woff2', 'fonts/martian-mono-latin-wdth-normal.woff2', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-512.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('bp-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const fresh = fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) e.waitUntil(cache.put(e.request, r.clone())); return r; });
    const slow = new Promise((done) => setTimeout(done, 4000));
    const got = await Promise.race([fresh.catch(() => null), slow]);
    if (got?.ok) return got;
    return (await cache.match(e.request, { ignoreSearch: true })) ?? fresh;
  })());
});
