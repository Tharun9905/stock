'use strict';

const CACHE_NAME = 'market-mitra-v4';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/dom.js',
  './js/math.js',
  './js/storage.js',
  './js/i18n.js',
  './js/firebase-config.js',
  './js/cloud.js',
  './data/course.json',
  './assets/favicon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/hero-market.webp',
  './assets/chai-shop.webp',
  './assets/fonts/dm-sans-regular.ttf',
  './assets/fonts/dm-sans-bold.ttf',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache cross-origin Firebase Auth / Firestore requests.
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML and course JSON so updates roll out cleanly, falling back to cache offline.
  const isDynamic =
    req.mode === 'navigate' ||
    url.pathname.endsWith('/course.json') ||
    url.pathname.endsWith('/course-en.json') ||
    url.pathname.endsWith('.html');

  if (isDynamic) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  // Cache-first for immutable-style static assets (fonts, WebP, icons, CSS, JS).
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
