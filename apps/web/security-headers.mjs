// Web 端安全响应头（由 next.config.mjs 的 headers() 统一应用到所有路由）。
// 纯 JS（ESM）以便 next.config.mjs 直接导入，并被 Vitest 单元测试覆盖。

export const WEB_PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';
export const WEB_HSTS_VALUE = 'max-age=15552000; includeSubDomains';

/**
 * 构建 Web 页面内容安全策略：
 * - 资源全部同源（Next.js 代理 /api/* 到 API），图片/媒体允许 data: 与 blob:（预览弹窗）
 * - Next.js 页面包含内联启动脚本与内联样式，当前需 'unsafe-inline'（尚未采用 nonce，见 known-limitations）
 * - 开发模式额外允许 'unsafe-eval'（React Refresh / HMR）与 ws: / wss:（热更新连接）
 */
export function buildWebContentSecurityPolicy({ production = true } = {}) {
  const scriptSrc = ["'self'", "'unsafe-inline'", ...(production ? [] : ["'unsafe-eval'"])];
  const connectSrc = ["'self'", ...(production ? [] : ['ws:', 'wss:'])];
  const directives = [
    ["default-src", ["'self'"]],
    ['script-src', scriptSrc],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:']],
    ['media-src', ["'self'", 'blob:']],
    ['font-src', ["'self'", 'data:']],
    ['connect-src', connectSrc],
    ['worker-src', ["'self'", 'blob:']],
    ['manifest-src', ["'self'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(' ')}`).join('; ');
}

/** 构建 Web 端安全响应头列表（Next.js headers() 格式） */
export function buildWebSecurityHeaders({ production = process.env.NODE_ENV === 'production' } = {}) {
  const headers = [
    { key: 'Content-Security-Policy', value: buildWebContentSecurityPolicy({ production }) },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: WEB_PERMISSIONS_POLICY },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'X-DNS-Prefetch-Control', value: 'off' },
  ];
  if (production) {
    headers.push({ key: 'Strict-Transport-Security', value: WEB_HSTS_VALUE });
  }
  return headers;
}
