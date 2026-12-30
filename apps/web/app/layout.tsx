import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { Providers } from '@/components/providers';
import { PwaRegister } from '@/components/pwa/pwa-register';

import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'AI 创作工坊',
    template: '%s · AI 创作工坊',
  },
  description: '把想法，变成精彩内容。面向营销内容创作的 AI 工作台。',
  applicationName: 'AI 创作工坊',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'AI 创作工坊',
    statusBarStyle: 'default',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#4F46E5',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
        <PwaRegister />
      </body>
    </html>
  );
}
