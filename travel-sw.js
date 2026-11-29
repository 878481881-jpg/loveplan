// LovePlan travel-fast PWA 离线壳 Service Worker (v2 - 本地零外链极速版)
const CACHE_SHELL = 'loveplan-travel-shell-v3';
const CACHE_STATIC = 'loveplan-travel-static-v3';

const SHELL_ASSETS = [
    './travel-fast.html',
    './travel-fast.css',
    './crypto-media.js',
    './memorial-lock.js',
    './manifest.json',
    './apple-touch-icon.png',
    './assets/travel/leaflet.min.css',
    './assets/travel/leaflet.min.js',
    './assets/travel/china-provinces-lite.json'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_SHELL)
            .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((k) => k !== CACHE_SHELL && k !== CACHE_STATIC)
                    .map((k) => caches.delete(k))
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.hostname === 'api.github.com') return;

    if (
        url.hostname === 'geo.datav.aliyun.com' ||
        ((url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'unpkg.com') && url.pathname.includes('leaflet'))
    ) {
        event.respondWith(
            caches.open(CACHE_STATIC).then((cache) =>
                cache.match(req).then((cached) => {
                    if (cached) return cached;
                    return fetch(req).then((res) => {
                        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
                        return res;
                    });
                })
            )
        );
        return;
    }

    if (url.origin === self.location.origin) {
        event.respondWith(
            caches.open(CACHE_SHELL).then((cache) =>
                cache.match(req).then((cached) => {
                    const netFetch = fetch(req).then((res) => {
                        if (res && res.ok) cache.put(req, res.clone());
                        return res;
                    }).catch(() => cached);
                    return cached || netFetch;
                })
            )
        );
    }
});
