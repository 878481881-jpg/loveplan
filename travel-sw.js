// LovePlan PWA 离线壳 Service Worker (v6 - HTML Network-First + 静态资源缓存)
const CACHE_SHELL = 'loveplan-shell-v6';
const CACHE_STATIC = 'loveplan-static-v6';

const SHELL_ASSETS = [
    './common.css',
    './common.js',
    './travel-fast.css',
    './crypto-media.js',
    './manifest.json',
    './apple-touch-icon.png',
    './icon-192.png',
    './icon-512.png',
    './assets/travel/leaflet.min.css',
    './assets/travel/leaflet.min.js',
    './assets/travel/china-provinces-lite.json'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_SHELL)
            .then((cache) => Promise.all(
                SHELL_ASSETS.map((url) => cache.add(url).catch(() => {}))
            ))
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

    // 1. GitHub API、动态数据 JSON 与加密媒体绝不走 SW 缓存
    if (
        url.hostname === 'api.github.com' ||
        url.pathname.endsWith('.dat') ||
        url.pathname.includes('/data/') ||
        url.pathname.endsWith('/gxgg.json') ||
        url.pathname.endsWith('/cities.json')
    ) {
        return;
    }

    // 2. Leaflet CDN 兜底静态资源缓存
    if ((url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'unpkg.com') && url.pathname.includes('leaflet')) {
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

    if (url.origin !== self.location.origin) return;

    // 3. HTML 页面与导航：Network-First（保证发版更新立刻生效，断网兜底读缓存）
    const isHtmlRequest = req.mode === 'navigate' ||
        url.pathname.endsWith('.html') ||
        url.pathname === '/' ||
        url.pathname.endsWith('/');

    if (isHtmlRequest) {
        event.respondWith(
            caches.open(CACHE_SHELL).then((cache) =>
                fetch(req).then((res) => {
                    if (res && res.ok) cache.put(req, res.clone());
                    return res;
                }).catch(() => cache.match(req))
            )
        );
        return;
    }

    // 4. 同源静态白名单资源（CSS/JS/图标/本地GeoJSON）：Stale-While-Revalidate
    const isStaticAsset = /\.(css|js|png|jpg|jpeg|svg|webp|ico|json)$/i.test(url.pathname);
    if (isStaticAsset) {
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
