'use client';

import { useEffect } from 'react';

import { PWA_SERVICE_WORKER_PATH, unregisterStalePwa } from '@/lib/pwa';

/**
 * 注册 Service Worker（仅生产环境；开发环境不注册，并注销此前生产构建留下的 Service Worker、清理 PWA 缓存，
 * 避免 next dev 被残留 Service Worker 接管导航/缓存旧静态资源，或在开发服务未启动时回退到离线页）。
 * 挂载在根布局中，不渲染任何可见内容。
 */
export function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    if (process.env.NODE_ENV !== 'production') {
      void unregisterStalePwa().catch(() => undefined);
      return;
    }
    const register = (): void => {
      navigator.serviceWorker.register(PWA_SERVICE_WORKER_PATH, { scope: '/' }).catch(() => undefined);
    };
    if (document.readyState === 'complete') {
      register();
      return;
    }
    window.addEventListener('load', register, { once: true });
    return () => window.removeEventListener('load', register);
  }, []);

  return null;
}
