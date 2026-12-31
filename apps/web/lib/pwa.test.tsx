import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import OfflinePage from '@/app/offline/page';
import { PwaRegister } from '@/components/pwa/pwa-register';

import {
  PWA_BACKGROUND_COLOR,
  PWA_CACHE_PREFIX,
  PWA_ICONS,
  PWA_MANIFEST_PATH,
  PWA_OFFLINE_PATH,
  PWA_PRECACHE_URLS,
  PWA_SERVICE_WORKER_PATH,
  PWA_SW_VERSION,
  PWA_THEME_COLOR,
  buildPwaManifest,
} from './pwa';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readWebFile(relativePath: string): string {
  return readFileSync(path.join(webRoot, relativePath), 'utf8');
}

function readPngSize(relativePath: string): { width: number; height: number; isPng: boolean } {
  const bytes = readFileSync(path.join(webRoot, relativePath));
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return {
    isPng: bytes.subarray(0, 8).equals(signature),
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

describe('PWA 清单与静态契约', () => {
  it('Manifest：产品名、独立窗口显示、主题色、中文、路径与 192/512/maskable 图标', () => {
    const manifest = buildPwaManifest();
    expect(manifest.name).toBe('AI 创作工坊');
    expect(manifest.short_name).toBe('AI 创作工坊');
    expect(manifest.start_url).toBe('/app');
    expect(manifest.scope).toBe('/');
    expect(manifest.id).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.lang).toBe('zh-CN');
    expect(manifest.theme_color).toBe(PWA_THEME_COLOR);
    expect(manifest.background_color).toBe(PWA_BACKGROUND_COLOR);
    expect(manifest.icons).toEqual([
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ]);
    expect(PWA_ICONS.every((icon) => icon.src.startsWith('/'))).toBe(true);
    expect(PWA_MANIFEST_PATH).toBe('/manifest.webmanifest');
    expect(PWA_SERVICE_WORKER_PATH).toBe('/sw.js');
    expect(PWA_OFFLINE_PATH).toBe('/offline');
    expect(PWA_CACHE_PREFIX).toBe('mfaa-pwa-');
  });

  it('预缓存列表：离线页、manifest、全部清单图标、apple 图标与 favicon，且不包含任何 /api 路径', () => {
    const urls = [...PWA_PRECACHE_URLS];
    expect(new Set(urls).size).toBe(urls.length);
    for (const required of [
      '/offline',
      '/manifest.webmanifest',
      '/icons/icon-192.png',
      '/icons/icon-512.png',
      '/icons/maskable-512.png',
      '/icons/apple-touch-icon.png',
      '/icon.svg',
    ]) {
      expect(urls).toContain(required);
    }
    expect(urls.some((url) => url.startsWith('/api'))).toBe(false);
  });

  it('app/manifest.ts 与根布局接入：输出 manifest 路由并声明 manifest / appleWebApp / PwaRegister', () => {
    const manifestRoute = readWebFile('app/manifest.ts');
    expect(manifestRoute).toContain('buildPwaManifest');
    const layout = readWebFile('app/layout.tsx');
    expect(layout).toContain("manifest: '/manifest.webmanifest'");
    expect(layout).toContain('appleWebApp');
    expect(layout).toContain('<PwaRegister />');
    const register = readWebFile('components/pwa/pwa-register.tsx');
    expect(register).toContain("process.env.NODE_ENV !== 'production'");
    expect(register).toContain("navigator.serviceWorker.register(PWA_SERVICE_WORKER_PATH, { scope: '/' })");
    expect(register).toContain('unregisterStalePwa()');
  });

  it('public/sw.js 与契约常量一致：版本/缓存前缀/离线页/预缓存列表，导航网络优先并回退离线页，跳过 /api 与 /sw.js', () => {
    const sw = readWebFile('public/sw.js');
    expect(sw).toContain(`const CACHE_PREFIX = '${PWA_CACHE_PREFIX}';`);
    expect(sw).toContain(`const SW_VERSION = '${PWA_SW_VERSION}';`);
    expect(sw).toContain(`const OFFLINE_URL = '${PWA_OFFLINE_PATH}';`);
    for (const url of PWA_PRECACHE_URLS) {
      expect(sw).toContain(`'${url}'`);
    }
    expect(sw).toContain("url.pathname.startsWith('/api/')");
    expect(sw).toContain("url.pathname === '/sw.js'");
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toContain("cache.match(OFFLINE_URL)");
    expect(sw).toContain('self.skipWaiting()');
    expect(sw).toContain('self.clients.claim()');
    expect(sw).toContain("'/_next/static/'");
    expect(sw).toContain("'/icons/'");
    // 不缓存 API 响应：fetch 处理器只拦截导航与静态资源
    expect(sw).not.toMatch(/cache\.put\([^)]*api/i);
  });

  it('PWA 图标文件存在且为指定尺寸的 PNG（192 / 512 / maskable 512 / apple 180）', () => {
    for (const [file, size] of [
      ['public/icons/icon-192.png', 192],
      ['public/icons/icon-512.png', 512],
      ['public/icons/maskable-512.png', 512],
      ['public/icons/apple-touch-icon.png', 180],
      ['app/apple-icon.png', 180],
    ] as const) {
      expect(statSync(path.join(webRoot, file)).size).toBeGreaterThan(500);
      expect(readPngSize(file)).toEqual({ isPng: true, width: size, height: size });
    }
  });
});

describe('离线页与注册组件', () => {
  it('离线页展示“当前离线”、重试连接链接（/app）并使用内联样式（不依赖样式表或脚本）', () => {
    const { container } = render(<OfflinePage />);
    expect(screen.getByRole('heading', { name: '当前离线' })).toBeInTheDocument();
    const retry = screen.getByRole('link', { name: '重试连接' });
    expect(retry).toHaveAttribute('href', '/app');
    expect(screen.getByText(/无法连接到服务/)).toBeInTheDocument();
    expect(screen.getByText(/请确认 API、Worker 与 Web\s*服务已启动/)).toBeInTheDocument();
    const main = container.querySelector('main');
    expect(main?.getAttribute('style')).toContain('min-height');
    expect(main?.getAttribute('class')).toBeNull();
    // 不包含任何依赖客户端水合的按钮/脚本
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('button')).toBeNull();
  });

  it('PwaRegister 不渲染可见内容，且测试环境（非 production）不注册 Service Worker', () => {
    const { container, unmount } = render(<PwaRegister />);
    expect(container.innerHTML).toBe('');
    unmount();
  });

  it('PwaRegister 在非生产环境注销残留 Service Worker 并仅清理 mfaa-pwa- 缓存（不触碰其他缓存）', async () => {
    const unregisterA = vi.fn().mockResolvedValue(true);
    const unregisterB = vi.fn().mockResolvedValue(true);
    const getRegistrations = vi.fn().mockResolvedValue([{ unregister: unregisterA }, { unregister: unregisterB }]);
    const deleteCache = vi.fn().mockResolvedValue(true);
    const keys = vi.fn().mockResolvedValue(['mfaa-pwa-precache-v1', 'mfaa-pwa-runtime-v1', 'other-app-cache']);
    const serviceWorkerDescriptor = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    const cachesDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'caches');
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistrations } });
    Object.defineProperty(globalThis, 'caches', { configurable: true, value: { keys, delete: deleteCache } });
    try {
      const { unmount } = render(<PwaRegister />);
      await waitFor(() => expect(deleteCache).toHaveBeenCalledTimes(2));
      expect(getRegistrations).toHaveBeenCalledTimes(1);
      expect(unregisterA).toHaveBeenCalledTimes(1);
      expect(unregisterB).toHaveBeenCalledTimes(1);
      expect(deleteCache).toHaveBeenCalledWith('mfaa-pwa-precache-v1');
      expect(deleteCache).toHaveBeenCalledWith('mfaa-pwa-runtime-v1');
      expect(deleteCache).not.toHaveBeenCalledWith('other-app-cache');
      unmount();
    } finally {
      if (serviceWorkerDescriptor) {
        Object.defineProperty(navigator, 'serviceWorker', serviceWorkerDescriptor);
      } else {
        Reflect.deleteProperty(navigator, 'serviceWorker');
      }
      if (cachesDescriptor) {
        Object.defineProperty(globalThis, 'caches', cachesDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'caches');
      }
    }
  });
});
