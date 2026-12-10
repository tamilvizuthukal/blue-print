const CACHE_NAME = 'tv-blueprint-cache-v1';
const APP_SHELL_URLS = ['/', '/index.html', '/manifest.json'];

const STATIC_ASSET_PREFIXES = ['/assets/', '/fonts/', '/img/', '/images/'];
const CACHEABLE_GET_APIS = [
  '/api/init',
  '/api/curriculums',
  '/api/question-paper-types',
  '/api/discourses',
  '/api/managed-exams',
  '/api/blueprints',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_URLS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 1. Static assets (Vite hashed bundles, fonts, images): Cache-first with background refresh
  if (STATIC_ASSET_PREFIXES.some((prefix) => url.pathname.startsWith(prefix)) || url.pathname === '/manifest.json') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              cache.put(request, response.clone()).catch(() => {});
            }
            return response;
          })
          .catch(() => null);

        return cached || (await networkPromise) || Response.error();
      })
    );
    return;
  }

  // 2. Navigation requests (App shell): Network-first, fall back to cached /index.html
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            cache.put('/', response.clone()).catch(() => {});
          }
          return response;
        } catch {
          return (await cache.match(request)) || (await cache.match('/')) || (await cache.match('/index.html')) || Response.error();
        }
      })
    );
    return;
  }

  // 3. Read-only GET APIs: Network-first with cached fallback for offline boot
  if (CACHEABLE_GET_APIS.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            cache.put(request, response.clone()).catch(() => {});
          }
          return response;
        } catch {
          return (await cache.match(request)) || new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      })
    );
  }
});
