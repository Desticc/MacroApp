// Bewaart de app op de telefoon zodat hij ook zonder internet opent.
// Verhoog VERSION na een update, dan haalt de telefoon de nieuwe bestanden op.
const VERSION = 'macroapp-v1';
const FILES = [
  './', './index.html', './style.css', './app.js', './engine.js', './seed-foods.js',
  './vendor/fflate.min.js', './manifest.webmanifest',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // o.a. de Claude-API niet cachen
  // Eerst het netwerk (zodat updates meteen binnenkomen), anders de opgeslagen versie.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
  );
});
