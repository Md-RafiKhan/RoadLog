/* RoadLog service worker: lets the app open and work without internet.
   Change VERSION whenever you want every phone to drop its old cached files. */
var VERSION = 'roadlog-v3';
var SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'config.js', 'manifest.json',
  'favicon.svg', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
var CDN = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    var jobs = SHELL.map(function (u) { return c.add(u).catch(function () {}); });
    CDN.forEach(function (u) {
      jobs.push(fetch(new Request(u, { mode: 'no-cors' })).then(function (r) { return c.put(u, r); }).catch(function () {}));
    });
    return Promise.all(jobs);
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

/* Own files: try the network first (so updates show up), fall back to the saved copy. */
function networkFirst(req, key) {
  return new Promise(function (resolve) {
    var done = false;
    function fromCache() {
      return caches.match(key || req, { ignoreSearch: true }).then(function (c) {
        if (!done) { done = true; resolve(c || Response.error()); }
      });
    }
    var timer = setTimeout(function () { caches.match(key || req, { ignoreSearch: true }).then(function (c) { if (c && !done) { done = true; resolve(c); } }); }, 4000);
    fetch(req).then(function (r) {
      clearTimeout(timer);
      if (r && r.ok) { var copy = r.clone(); caches.open(VERSION).then(function (c) { c.put(key || req, copy); }); }
      if (!done) { done = true; resolve(r); }
    }).catch(function () { clearTimeout(timer); fromCache(); });
  });
}

/* Libraries and fonts: use the saved copy at once, refresh it in the background. */
function staleWhileRevalidate(req) {
  return caches.match(req).then(function (cached) {
    var net = fetch(req).then(function (r) {
      if (r && (r.ok || r.type === 'opaque')) { var copy = r.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
      return r;
    }).catch(function () { return cached || Response.error(); });
    return cached || net;
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (/\.supabase\.(co|in)$/.test(url.hostname)) return;        /* never cache account or database calls */
  if (req.mode === 'navigate') { e.respondWith(networkFirst(req, 'index.html')); return; }
  if (url.origin === self.location.origin) { e.respondWith(networkFirst(req)); return; }
  e.respondWith(staleWhileRevalidate(req));
});
