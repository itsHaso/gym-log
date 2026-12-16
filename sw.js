// Service worker: a small script the browser runs in the background.
// It saves the app's files so the app opens with no signal at the gym.
//
// Strategy "stale-while-revalidate": answer from the saved copy instantly, then
// fetch a fresh copy in the background for next time. So after an update,
// the new version shows up on the second open.

const CACHE = 'gym-log-v1';
const FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './db.js',
  './logic.js',
  './seed.js',
  './scan.js',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting(); // take over right away instead of waiting for all tabs to close
});

self.addEventListener('activate', (event) => {
  // Remove caches from older versions (if CACHE is ever renamed).
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const fresh = fetch(request)
        .then((res) => {
          if (res.ok) cache.put(request, res.clone());
          return res;
        })
        .catch(() => cached); // offline: fall back to the saved copy
      if (cached) {
        event.waitUntil(fresh); // keep the worker alive until the refresh finishes
        return cached;
      }
      return fresh;
    }),
  );
});
