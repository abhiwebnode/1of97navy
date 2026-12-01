const CACHE_NAME = 'navy-1-97-static-v6';
const OFFLINE_URL = '/offlinex.html';

// Core static assets and HTML pages to precache on install
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/offlinex.html',
  '/directory.html',
  '/memorial.html',
  '/manifest.json',
  '/css/all.css',
  '/css/style.css',
  '/css/navy.css', 
  '/css/bootstrap.min.css',  
  '/js/main.js',                 
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-512x512.png'
];


// 1. Install Event: Pre-cache core files
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

// 2. Activate Event: Remove old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

// 3. Fetch Event
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle standard GET requests
  if (request.method !== 'GET') {
    return;
  }

  // Only this site's own files. Requests to Google (directory/ships scripts,
  // sign-in, sheets), CDNs etc. go straight to the network and are never
  // cached here — so member data is never stored or served stale.
  if (new URL(request.url).origin !== self.location.origin) {
    return;
  }

  // HTML Pages: Network-first, fall back to cache, then offline.html
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Cache the latest copy of visited static HTML pages
          if (response && response.status === 200) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const cachedResponse = await cache.match(request);
          return cachedResponse || cache.match(OFFLINE_URL);
        })
    );
    return;
  }

  // Site code (JS, CSS): Network-first so a site update is used straight away
  // (cache: 'no-cache' re-checks with the server instead of the browser cache).
  // Falls back to the cached copy when offline.
  const url = new URL(request.url);
  if (/\.(js|css)$/.test(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.status === 200) {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Other static assets (images, fonts): Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseToCache);
            });
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});