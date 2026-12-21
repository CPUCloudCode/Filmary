/* global self, caches */
/*
 * Taleshelf service worker. Makes the app installable and shows an offline page when the network
 * is gone. Privacy: it never stores pages, API responses or anything personal; only hashed build
 * assets, fonts, icons and the static offline page are cached.
 */
const VERSION = 'taleshelf-static-v1';
const OFFLINE = '/offline.html';
const PRECACHE = [OFFLINE, '/icon.svg', '/icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            // Also the caches from before the rename to Taleshelf (filmary-static-…).
            .filter((key) => /^(taleshelf|filmary)-static-/.test(key) && key !== VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

const passThrough = /^\/(api|auth|oauth|staff|support|\.well-known)(\/|$)/;
const immutable = /^\/(_next\/static|fonts|icons)\//;

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || passThrough.test(url.pathname)) return;
  if (request.mode === 'navigate') {
    // Pages are always loaded from the network; offline, the static offline page answers.
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE)));
    return;
  }
  if (PRECACHE.includes(url.pathname)) {
    // The offline page's own files (icon) must work without a network.
    event.respondWith(fetch(request).catch(() => caches.match(url.pathname)));
    return;
  }
  if (immutable.test(url.pathname)) {
    event.respondWith(
      caches.open(VERSION).then((cache) =>
        cache.match(request).then(
          (hit) =>
            hit ||
            fetch(request).then((response) => {
              if (response.ok) cache.put(request, response.clone());
              return response;
            }),
        ),
      ),
    );
  }
});
