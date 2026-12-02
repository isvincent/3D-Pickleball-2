/* =========================================================================
   匹克球 3D 互動教學館 — Service Worker
   發佈新版時請修改 VERSION，舊快取會在 activate 時自動清除。
   ========================================================================= */
const VERSION = '1.0.0';
const STATIC_CACHE = `pb3d-static-v${VERSION}`;
const RUNTIME_CACHE = `pb3d-runtime-v${VERSION}`;
const RUNTIME_MAX_ENTRIES = 150;

// 本站檔案（App Shell）
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/pwa.js',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

// 第三方函式庫（安裝時預先快取，確保離線可用）
const CDN_ASSETS = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js',
  'https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js'
];

const CDN_HOSTS = [
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await cache.addAll(APP_SHELL);
    // CDN 失敗不影響安裝，之後瀏覽時會再以執行期快取補上
    await Promise.all(CDN_ASSETS.map((url) =>
      cache.add(new Request(url, { mode: 'cors', credentials: 'omit' })).catch(() => {})
    ));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith('pb3d-') && k !== STATIC_CACHE && k !== RUNTIME_CACHE)
      .map((k) => caches.delete(k)));
    if (self.registration.navigationPreload) {
      await self.registration.navigationPreload.enable().catch(() => {});
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // 1) 頁面導覽：網路優先，離線時回傳快取的首頁
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstPage(event));
    return;
  }

  // 2) 本站靜態檔：Stale-While-Revalidate（先給快取、背景更新）
  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(request, STATIC_CACHE));
    return;
  }

  // 3) CDN 函式庫與字型：快取優先（版本固定的檔案）
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
  }
});

async function networkFirstPage(event) {
  try {
    const preload = await event.preloadResponse;
    const response = preload || await fetch(event.request);
    if (response && response.ok) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put('./index.html', response.clone());
    }
    return response;
  } catch (err) {
    return (await caches.match('./index.html'))
      || (await caches.match(event.request, { ignoreSearch: true }))
      || new Response('<h1>目前離線</h1><p>請連上網路後再試一次。</p>', {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request).then((response) => {
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  }).catch(() => null);
  return cached || (await network) || new Response('', { status: 504 });
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === 'opaque')) {
      const cache = await caches.open(cacheName);
      await cache.put(request, response.clone());
      trimCache(cacheName, RUNTIME_MAX_ENTRIES);
    }
    return response;
  } catch (err) {
    return new Response('', { status: 504 });
  }
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((k) => cache.delete(k)));
}
