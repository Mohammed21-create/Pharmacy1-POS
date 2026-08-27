const CACHE_NAME = 'pharmacy-pos-shell-v3';

const APP_SHELL = [
  '/',
  '/login.html',
  '/admin.html',
  '/cashier.html',
  '/css/style.css',
  '/js/api.js',
  '/js/socket-client.js',
  '/js/printer.js',
  '/js/login.js',
  '/js/admin.js',
  '/js/cashier.js',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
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
  const url = new URL(event.request.url);

  // Never cache API calls or the Socket.IO transport - the POS needs live data,
  // never stale stock counts or prices.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) {
    return;
  }

  // Network-first for the app shell: always try to get the latest HTML/CSS/JS
  // first (so a deployed update shows up on next reload without anyone having
  // to clear their cache), falling back to the cached copy only when offline.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok && event.request.method === 'GET') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
