/*
  Offline cache for the zine app. Saves every file in precache.js on install, then serves from
  the cache first, so the iPad keeps working at a pop-up with no Wi-Fi. A new build changes
  PRECACHE.version, which installs a fresh cache and clears the old one.
  Kept to what Safari 12 supports (no async/await in the worker, no navigation preload).
*/
// build.py rewrites this line with each build's version. That changes sw.js itself, which is
// what browsers (Safari 12 especially) compare to notice a new version, and the ?v= keeps
// precache.js from coming out of a stale HTTP cache.
importScripts('precache.js?v=dd5365ff5ba7');

var CACHE = 'bwr-zines-' + self.PRECACHE.version;

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(self.PRECACHE.files); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('bwr-zines-') === 0 && k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      // the app shell is "./" whatever the query or hash
      var key = req.mode === 'navigate' ? './' : req;
      return cache.match(key, { ignoreSearch: true }).then(function (hit) {
        return hit || fetch(req);
      });
    })
  );
});
