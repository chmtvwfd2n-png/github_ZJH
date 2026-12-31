import { PRODUCT } from '@mfaa/contracts';

/**
 * PWA（渐进式 Web 应用）静态契约：
 * - Manifest：名称/主题色/独立窗口显示/图标（192、512、maskable）
 * - Service Worker：仅缓存离线页、manifest 与图标等静态资源；页面导航网络优先、离线回退离线页；
 *   /api/* 与 Next 数据请求不缓存（始终走网络）
 * 注意：public/sw.js 为静态文件，其中的 CACHE_PREFIX / SW_VERSION / OFFLINE_URL 需与这里保持一致（有单元测试校验）。
 */

export const PWA_MANIFEST_PATH = '/manifest.webmanifest';
export const PWA_SERVICE_WORKER_PATH = '/sw.js';
export const PWA_OFFLINE_PATH = '/offline';
export const PWA_THEME_COLOR = '#4F46E5';
export const PWA_BACKGROUND_COLOR = '#F8FAFC';

/** Service Worker 缓存名前缀与版本（升级 SW_VERSION 会在 activate 时清理旧缓存） */
export const PWA_CACHE_PREFIX = 'mfaa-pwa-';
export const PWA_SW_VERSION = 'v1';

export interface PwaIcon {
  src: string;
  sizes: string;
  type: 'image/png';
  purpose: 'any' | 'maskable';
}

export const PWA_ICONS: readonly PwaIcon[] = [
  { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

/** Service Worker 安装时预缓存的同源资源（离线页 + manifest + 图标） */
export const PWA_PRECACHE_URLS: readonly string[] = [
  PWA_OFFLINE_PATH,
  PWA_MANIFEST_PATH,
  ...PWA_ICONS.map((icon) => icon.src),
  '/icons/apple-touch-icon.png',
  '/icon.svg',
];

/** 构建 Web App Manifest（由 app/manifest.ts 在 /manifest.webmanifest 输出） */
export function buildPwaManifest() {
  return {
    name: PRODUCT.name,
    short_name: PRODUCT.name,
    description: `${PRODUCT.slogan}。面向营销内容创作的 AI 工作台。`,
    lang: 'zh-CN',
    dir: 'ltr' as const,
    id: '/',
    start_url: '/app',
    scope: '/',
    display: 'standalone' as const,
    orientation: 'any' as const,
    theme_color: PWA_THEME_COLOR,
    background_color: PWA_BACKGROUND_COLOR,
    icons: PWA_ICONS.map((icon) => ({ ...icon })),
  };
}

/** 删除本应用的 PWA 缓存（仅 mfaa-pwa- 前缀，不触碰同源其他缓存） */
export async function clearPwaCaches(): Promise<void> {
  if (typeof caches === 'undefined') {
    return;
  }
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith(PWA_CACHE_PREFIX)).map((key) => caches.delete(key)));
}

/**
 * 开发环境清理：注销此前生产构建注册的 Service Worker，并删除 PWA 缓存。
 * Service Worker 仅在生产构建注册，但一旦注册会持久保留在浏览器中；之后运行 `next dev` 时它仍会接管导航与
 * `/_next/static/*`（缓存优先，可能返回旧构建产物），并在开发服务未启动/重启期间把导航回退到离线页。
 */
export async function unregisterStalePwa(): Promise<void> {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
  }
  await clearPwaCaches();
}
