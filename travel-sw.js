// LovePlan PWA 极速离线壳 Service Worker (v7 - HTML SWR + CDN/静态秒开)
const CACHE_SHELL = 'loveplan-shell-v7';
const CACHE_STATIC = 'loveplan-static-v7';

const SHELL_ASSETS = [
    './common.css',
    './common.js',
    './manifest.json'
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

    // 2. 第三方静态核心脚本/样式（Tailwind CDN / jsDelivr Lunar & Leaflet / unpkg）：Stale-While-Revalidate 秒开
    const isAllowedCdn =
        url.hostname === 'cdn.tailwindcss.com' ||
        url.hostname === 'cdn.jsdelivr.net' ||
        url.hostname === 'unpkg.com';

    if (isAllowedCdn) {
        event.respondWith(
            caches.open(CACHE_STATIC).then((cache) =>
                cache.match(req).then((cached) => {
                    const netFetch = fetch(req).then((res) => {
                        if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
                        return res;
                    }).catch(() => cached);
                    return cached || netFetch;
                })
            )
        );
        return;
    }

    if (url.origin !== self.location.origin) return;

    // 3. HTML 页面与导航：Stale-While-Revalidate（本地秒开渲染，后台静默刷新最新版）
    const isHtmlRequest = req.mode === 'navigate' ||
        url.pathname.endsWith('.html') ||
        url.pathname === '/' ||
        url.pathname.endsWith('/');

    if (isHtmlRequest) {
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
