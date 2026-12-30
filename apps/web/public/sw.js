// AI 创作工坊 Service Worker（PWA）：
// - 安装时预缓存离线页 /offline、manifest 与图标
// - 页面导航：网络优先，离线或网络失败时回退到缓存的 /offline
// - /_next/static/*、/icons/* 等静态资源：缓存优先（带哈希的静态资源不可变；图标改动随 SW_VERSION 升级清理）
// - /api/*、/sw.js 与其余请求不拦截（API 响应不缓存，始终走网络）
// 注意：CACHE_PREFIX / SW_VERSION / OFFLINE_URL 与 apps/web/lib/pwa.ts 保持一致（有单元测试校验）。

const CACHE_PREFIX = 'mfaa-pwa-';
const SW_VERSION = 'v1';
const PRECACHE_CACHE = `${CACHE_PREFIX}precache-${SW_VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${SW_VERSION}`;
const OFFLINE_URL = '/offline';

const PRECACHE_URLS = [
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/icon.svg',
];

const RUNTIME_CACHE_PREFIXES = ['/_next/static/', '/icons/'];
const RUNTIME_CACHE_EXACT = ['/icon.svg', '/apple-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE_CACHE);
      // 单个资源失败不阻塞安装，但尽量预取最新版本
      await Promise.all(
        PRECACHE_URLS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== PRECACHE_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

function isRuntimeCacheable(pathname) {
  return (
    RUNTIME_CACHE_EXACT.includes(pathname) ||
    RUNTIME_CACHE_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

async function handleNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(PRECACHE_CACHE);
    const offline = await cache.match(OFFLINE_URL);
    if (offline) {
      return offline;
    }
    return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>当前离线</title><body>当前离线，请检查网络连接后重试。</body></html>', {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
}

async function handleRuntimeAsset(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') {
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }
  if (isRuntimeCacheable(url.pathname)) {
    event.respondWith(handleRuntimeAsset(request));
  }
});
