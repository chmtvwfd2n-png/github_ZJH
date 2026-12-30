import { buildWebSecurityHeaders } from './security-headers.mjs';

const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // 关闭开发环境的悬浮指示器，避免遮挡侧栏底部导航与移动端底部导航
  devIndicators: false,
  transpilePackages: ['@mfaa/contracts'],
  eslint: {
    // 根目录统一执行 ESLint；避免 next build 期间重复/交互式 lint
    ignoreDuringBuilds: true,
  },
  async headers() {
    // 安全响应头（CSP / nosniff / X-Frame-Options / Referrer-Policy / Permissions-Policy / COOP / HSTS）；开发模式的 CSP 额外允许 HMR 所需的 eval 与 ws，生产模式追加 HSTS
    return [
      {
        source: '/(.*)',
        headers: buildWebSecurityHeaders(),
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${apiInternalUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
