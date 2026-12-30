// 套件：安全响应头、CSP、限流响应头与 PWA 静态资源（安全加固 + PWA 切片回归）
import { newPage } from '../lib/harness.mjs';

const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

export default {
  name: 'security',
  title: '安全响应头、CSP 与 PWA 静态资源',
  async run(ctx) {
    const { context, page } = await newPage(ctx, { label: 'security', width: 1440, height: 900 });
    try {
      const loginResponse = await page.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
      const headers = loginResponse.headers();
      const csp = headers['content-security-policy'] ?? '';
      ctx.check(
        '页面 CSP：default-src self / script-src self+unsafe-inline / frame-ancestors none / object-src none / base-uri self',
        csp.includes("default-src 'self'") &&
          csp.includes("script-src 'self' 'unsafe-inline'") &&
          csp.includes("frame-ancestors 'none'") &&
          csp.includes("object-src 'none'") &&
          csp.includes("base-uri 'self'"),
        csp,
      );
      if (ctx.mode === 'prod') {
        ctx.check(
          '生产 CSP 不含 unsafe-eval 与 ws:，且下发 HSTS',
          !csp.includes("'unsafe-eval'") && !csp.includes('ws:') && headers['strict-transport-security'] === 'max-age=15552000; includeSubDomains',
        );
      } else {
        ctx.check(
          '开发 CSP 含 HMR 所需的 unsafe-eval 与 ws:，且不下发 HSTS',
          csp.includes("'unsafe-eval'") && csp.includes('ws:') && headers['strict-transport-security'] === undefined,
        );
      }
      ctx.check(
        '页面安全响应头：nosniff / X-Frame-Options DENY / Referrer-Policy / Permissions-Policy / COOP / X-DNS-Prefetch-Control / 无 X-Powered-By',
        headers['x-content-type-options'] === 'nosniff' &&
          headers['x-frame-options'] === 'DENY' &&
          headers['referrer-policy'] === 'strict-origin-when-cross-origin' &&
          (headers['permissions-policy'] ?? '').includes('camera=()') &&
          headers['cross-origin-opener-policy'] === 'same-origin' &&
          headers['x-dns-prefetch-control'] === 'off' &&
          headers['x-powered-by'] === undefined,
      );

      // API 经 Next 代理的安全响应头与限流头
      const apiResult = await page.evaluate(async () => {
        const health = await fetch('/api/health');
        const plans = await fetch('/api/v1/plans');
        return {
          health: { status: health.status, headers: Object.fromEntries(health.headers.entries()) },
          plans: { status: plans.status, headers: Object.fromEntries(plans.headers.entries()) },
        };
      });
      const healthHeaders = apiResult.health.headers;
      ctx.check(
        'API /api/health：严格 CSP（default-src none）、no-store 与 nosniff / X-Frame-Options / Referrer-Policy / CORP',
        apiResult.health.status === 200 &&
          healthHeaders['content-security-policy'] === API_CSP &&
          (healthHeaders['cache-control'] ?? '').includes('no-store') &&
          healthHeaders['x-content-type-options'] === 'nosniff' &&
          healthHeaders['x-frame-options'] === 'DENY' &&
          healthHeaders['referrer-policy'] === 'no-referrer' &&
          healthHeaders['cross-origin-resource-policy'] === 'same-origin',
        JSON.stringify({ csp: healthHeaders['content-security-policy'], cc: healthHeaders['cache-control'] }),
      );
      ctx.check(
        'API /api/v1/plans：200 且带 X-RateLimit-Limit / Remaining / Reset 限流响应头',
        apiResult.plans.status === 200 &&
          /^\d+$/.test(apiResult.plans.headers['x-ratelimit-limit'] ?? '') &&
          /^\d+$/.test(apiResult.plans.headers['x-ratelimit-remaining'] ?? '') &&
          /^\d+$/.test(apiResult.plans.headers['x-ratelimit-reset'] ?? ''),
        JSON.stringify({
          limit: apiResult.plans.headers['x-ratelimit-limit'],
          remaining: apiResult.plans.headers['x-ratelimit-remaining'],
        }),
      );

      // PWA 静态资源
      const manifest = await page.evaluate(async () => {
        const response = await fetch('/manifest.webmanifest');
        const text = await response.text();
        let body = null;
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
        return { status: response.status, type: response.headers.get('content-type') ?? '', body };
      });
      const manifestBody = manifest.body ?? {};
      ctx.check(
        '/manifest.webmanifest 可访问（application/manifest+json）且字段完整',
        manifest.status === 200 &&
          manifest.type.includes('application/manifest+json') &&
          manifestBody.name === 'AI 创作工坊' &&
          manifestBody.short_name === 'AI 创作工坊' &&
          manifestBody.start_url === '/app' &&
          manifestBody.scope === '/' &&
          manifestBody.display === 'standalone' &&
          manifestBody.lang === 'zh-CN' &&
          manifestBody.theme_color === '#4F46E5' &&
          Array.isArray(manifestBody.icons) &&
          manifestBody.icons.length === 3 &&
          manifestBody.icons.some((icon) => icon.purpose === 'maskable'),
        JSON.stringify({ name: manifestBody.name, display: manifestBody.display, icons: manifestBody.icons?.length }),
      );
      const iconChecks = await page.evaluate(async (icons) => {
        const results = [];
        for (const icon of icons) {
          const response = await fetch(icon.src);
          const buffer = await response.arrayBuffer();
          results.push({ src: icon.src, status: response.status, type: response.headers.get('content-type') ?? '', bytes: buffer.byteLength });
        }
        return results;
      }, manifestBody.icons ?? []);
      ctx.check(
        'manifest 图标均可加载为 PNG（体积 > 500 字节）',
        iconChecks.length === 3 && iconChecks.every((item) => item.status === 200 && item.type.includes('image/png') && item.bytes > 500),
        JSON.stringify(iconChecks.map((item) => `${item.src}:${item.bytes}`)),
      );
      const swStatus = await page.evaluate(async () => {
        const response = await fetch('/sw.js');
        const text = await response.text();
        return { status: response.status, type: response.headers.get('content-type') ?? '', hasOffline: text.includes("const OFFLINE_URL = '/offline'"), hasSkipApi: text.includes("url.pathname.startsWith('/api/')") };
      });
      ctx.check(
        '/sw.js 可访问（JavaScript）且声明离线回退与跳过 /api',
        swStatus.status === 200 && swStatus.type.includes('javascript') && swStatus.hasOffline && swStatus.hasSkipApi,
        JSON.stringify(swStatus),
      );
      const links = await page.evaluate(() => ({
        manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? null,
        appleIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ?? null,
        themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null,
      }));
      ctx.check(
        '页面声明 manifest / apple-touch-icon / theme-color',
        links.manifest === '/manifest.webmanifest' && Boolean(links.appleIcon) && links.themeColor === '#4F46E5',
        JSON.stringify(links),
      );
    } finally {
      await context.close();
    }
  },
};
