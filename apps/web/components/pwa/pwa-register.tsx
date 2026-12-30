'use client';

import { useEffect } from 'react';

import { PWA_SERVICE_WORKER_PATH } from '@/lib/pwa';

/**
 * 注册 Service Worker（仅生产环境；开发环境跳过，避免缓存影响 HMR 热更新）。
 * 挂载在根布局中，不渲染任何可见内容。
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      return;
    }
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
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
