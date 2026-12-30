// Илова интернет суст бўлса ҳам очилсин: аввал тармоқ, бўлмаса сақланган нусха.
const CACHE = 'harajatlar-1';
const FILES = [
  './', 'style.css', 'icons.js', 'audio.js', 'app.js', 'manifest.webmanifest', 'icon-180.png',
  'fonts/onest-cyrillic.woff2', 'fonts/onest-cyrillic-ext.woff2', 'fonts/onest-latin.woff2'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.endsWith('/Code.gs')) return; // Йўриқномадан доим энг янги код нусхалансин.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(e.request, { ignoreSearch: true });
    // no-cache: браузер 10 дақиқа сақлайдиган нусхани эмас, сайтдаги охиргисини сўраймиз.
    const network = fetch(e.request.url, { cache: 'no-cache' }).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    });
    if (!saved) return network;
    network.catch(() => {});
    const wait = new Promise((done) => setTimeout(done, 2500, saved));
    return Promise.race([network.catch(() => saved), wait]);
  })());
});
