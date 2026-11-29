const CACHE_NAME = 'trip-tracker-v40';
const ASSETS_TO_CACHE = [
    '/',
    '/index.html',
    '/index.css',
    '/assets/egs-login-bg.jpg',
    '/assets/egs-hero-banner.jpg',
    '/api-client.js',
    '/db.js',
    '/google-sheets-api.js',
    '/app.js',
    '/dashboard.js',
    '/trip-form.js',
    '/trip-list.js',
    '/reports.js',
    '/login.js',
    '/profiles.js',
    '/worker-view.js',
    '/settings.js',
    '/demo-data.js',
    '/icon-192.png',
    '/icon-512.png'
];

// Install — cache all core assets
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(ASSETS_TO_CACHE);
        })
    );
    self.skipWaiting();
});

// Activate — clean up old caches
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
            );
        })
    );
    self.clients.claim();
});

// Fetch — skip API/uploads/SSE; network-first with ignoreSearch cache fallback
self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);

    // Never intercept backend API, SSE streams, or uploaded receipts
    if (url.origin === location.origin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/'))) {
        return;
    }

    if (url.origin !== location.origin) {
        event.respondWith(
            caches.open(CACHE_NAME).then((cache) => {
                return fetch(event.request)
                    .then((response) => {
                        if (response && response.ok) cache.put(event.request, response.clone());
                        return response;
                    })
                    .catch(() => cache.match(event.request));
            })
        );
        return;
    }

    event.respondWith(
        fetch(event.request).then((response) => {
            if (response && response.ok) {
                const clone = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            return response;
        }).catch(async () => {
            const cached = await caches.match(event.request, { ignoreSearch: true });
            if (cached) return cached;
            if (event.request.mode === 'navigate') {
                return caches.match('/index.html');
            }
            return Response.error();
        })
    );
});
