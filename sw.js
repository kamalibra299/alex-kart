/* kart service worker - version 2.
   The previous worker kept one cache name (kart-v25) across deploys, which is how a phone went on
   serving pre-update files. This one names its cache by version, drops every other cache on
   activate, and serves the document network-first so a new build is what loads on the first open
   after a deploy. Everything else is network with a cache fallback; only the small install assets
   are precached, so the page is not duplicated into storage.
   Car models and radio tracks are fetched on demand and cached the first time they are used, so a
   car is downloaded once per device and works offline afterwards. */
const VERSION = 'kart-v34';
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-192.png', './icons/icon-maskable-512.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      /* Only OUR caches. Two games live on kamalibra299.github.io, so deleting every cache that is
         not this version's name deletes the other game's cache on every kart deploy. Scope it. */
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k.indexOf('kart-') === 0).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const isDoc = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') >= 0;
  if (isDoc) {
    /* network first, and network means the network: a plain fetch() is answered out of the
       browser's HTTP cache, so index.html (max-age=600) came back stale for ten minutes after a
       deploy and this line wrote that stale copy into the new cache. no-store skips the HTTP cache. */
    e.respondWith(
      fetch(req, { cache: 'no-store' }).then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put('./index.html', copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html').then((m) => m || caches.match('./')))
    );
    return;
  }
  /* Code is network-first, like the document. Cache-first for .js is how a deploy pairs a new
     shell with last release's bundle: the page loads, the old garage code looks for an element the
     new markup no longer has, and the feature throws before anyone clicks anything. Models, audio
     and the atlas stay cache-first - they are content, not code. */
  if (/\.(js|mjs)$/.test(url.pathname)) {
    e.respondWith(
      fetch(req, { cache: 'no-store' }).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(req).then((m) => m || Response.error()))
    );
    return;
  }
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.status === 200 && /\.(png|webmanifest|json|js|glb|mp3|webp)$/.test(url.pathname)) {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => hit))
  );
});
