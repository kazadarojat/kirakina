/* Supaya bisa dipasang di layar utama dan dibuka tanpa internet. Model dan WASM besar diambil sekali per versi. */
const CACHE = 'kirakina-__VERSION__';
const BIG = /\/(models|wasm|draco|basis)\//;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('kirakina-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(e.request);
    if (saved && BIG.test(url.pathname)) return saved;
    try {
      const fresh = await fetch(e.request);
      if (fresh.status === 200) cache.put(e.request, fresh.clone());
      return fresh;
    } catch (error) {
      if (saved) return saved;
      throw error;
    }
  })());
});
