/* Кеш застосунку: сторінка й іконки працюють без інтернету */
const VERSION = 'zoshyt-v1';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', function (e) {
 e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
 e.waitUntil(caches.keys().then(function (keys) {
  return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
 }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
 var req = e.request;
 if (req.method !== 'GET') return;
 var url = new URL(req.url);
 if (url.origin !== self.location.origin) return;
 if (req.mode === 'navigate') {
  e.respondWith(fetch(req).then(function (res) {
   var copy = res.clone();
   caches.open(VERSION).then(function (c) { c.put('./index.html', copy); });
   return res;
  }).catch(function () {
   return caches.match('./index.html').then(function (r) { return r || caches.match('./'); });
  }));
  return;
 }
 e.respondWith(caches.match(req).then(function (hit) {
  return hit || fetch(req).then(function (res) {
   if (res && res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
   return res;
  });
 }));
});
