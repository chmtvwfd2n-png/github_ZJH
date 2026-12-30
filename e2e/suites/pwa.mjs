// 套件：PWA 运行时（manifest / Service Worker 注册与预缓存 / 断网离线页回退 / 恢复在线）
// Service Worker 仅在生产构建注册（next build && next start）；开发模式下自动跳过（可设 E2E_PWA=1 强制运行）。
import { newPage } from '../lib/harness.mjs';

const EXPECTED_PRECACHE = [
  '/icon.svg',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/manifest.webmanifest',
  '/offline',
].sort();

export default {
  name: 'pwa',
  title: 'PWA 运行时（manifest / Service Worker / 离线回退）',
  async run(ctx) {
    if (ctx.mode !== 'prod' && process.env.E2E_PWA !== '1') {
      ctx.skip('开发模式不注册 Service Worker（仅生产构建验证）；使用 next build + next start 启动 Web 后重跑，或设 E2E_PWA=1 强制');
      return;
    }
    const { context, page } = await newPage(ctx, { label: 'pwa', width: 1440, height: 900 });
    try {
      const loginResponse = await page.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
      const headers = loginResponse.headers();
      const csp = headers['content-security-policy'] ?? '';
      ctx.check(
        '生产模式响应头：CSP 不含 unsafe-eval / ws:，含 HSTS',
        ctx.mode === 'prod' ? !csp.includes("'unsafe-eval'") && !csp.includes('ws:') && headers['strict-transport-security'] === 'max-age=15552000; includeSubDomains' : true,
        csp,
      );

      const manifestFetch = await page.evaluate(async () => {
        const response = await fetch('/manifest.webmanifest');
        return { status: response.status, type: response.headers.get('content-type') ?? '', body: await response.json() };
      });
      const manifest = manifestFetch.body;
      ctx.check(
        'manifest 可访问（application/manifest+json）且字段完整（AI 创作工坊 / /app / standalone / #4F46E5）',
        manifestFetch.status === 200 &&
          manifestFetch.type.includes('application/manifest+json') &&
          manifest.name === 'AI 创作工坊' &&
          manifest.short_name === 'AI 创作工坊' &&
          manifest.start_url === '/app' &&
          manifest.scope === '/' &&
          manifest.display === 'standalone' &&
          manifest.lang === 'zh-CN' &&
          manifest.theme_color === '#4F46E5',
      );
      const iconSizes = await page.evaluate(async (icons) => {
        const results = [];
        for (const icon of icons) {
          const actual = await new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(`${img.naturalWidth}x${img.naturalHeight}`);
            img.onerror = () => resolve('error');
            img.src = icon.src;
          });
          results.push({ src: icon.src, declared: icon.sizes, purpose: icon.purpose, actual });
        }
        return results;
      }, manifest.icons ?? []);
      ctx.check(
        'manifest 图标（192 / 512 / maskable 512）均可加载且实际尺寸与声明一致',
        iconSizes.length === 3 && iconSizes.every((item) => item.actual === item.declared) && manifest.icons.some((icon) => icon.purpose === 'maskable'),
        JSON.stringify(iconSizes.map((item) => `${item.src}:${item.actual}:${item.purpose}`)),
      );

      const swReady = await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.ready;
        return {
          scope: registration.scope,
          active: Boolean(registration.active),
          state: registration.active?.state ?? null,
          scriptURL: registration.active?.scriptURL ?? null,
        };
      });
      ctx.check(
        'Service Worker 已注册并激活（scope=/，脚本 /sw.js）',
        swReady.active && swReady.state === 'activated' && swReady.scope === `${ctx.baseUrl}/` && swReady.scriptURL === `${ctx.baseUrl}/sw.js`,
        JSON.stringify(swReady),
      );
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15_000 });
      ctx.check('当前页面已由 Service Worker 接管（clients.claim）', true);

      const precache = await page.evaluate(async () => {
        const keys = await caches.keys();
        const cache = await caches.open('mfaa-pwa-precache-v1');
        const requests = await cache.keys();
        return { keys: keys.sort(), urls: requests.map((request) => new URL(request.url).pathname).sort() };
      });
      ctx.check(
        '预缓存精确包含离线页、manifest 与全部图标',
        JSON.stringify(precache.urls) === JSON.stringify(EXPECTED_PRECACHE),
        JSON.stringify(precache.urls),
      );

      // 在线：登录并访问页面，填充运行时静态资源缓存
      await page.getByRole('button', { name: '演示账号一键登录' }).click();
      await page.waitForURL('**/app', { timeout: 25_000 });
      await page.getByText('可用额度').first().waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      await page.goto(`${ctx.baseUrl}/help`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '帮助中心' }).waitFor({ timeout: 15_000 });
      await page.goto(`${ctx.baseUrl}/app/remix`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '混剪', level: 1 }).waitFor({ timeout: 15_000 });
      ctx.check('生产构建在 CSP 下可正常登录并访问帮助中心与混剪页', true);

      const runtime = await page.evaluate(async () => {
        const cache = await caches.open('mfaa-pwa-runtime-v1');
        const requests = await cache.keys();
        return requests.map((request) => new URL(request.url).pathname);
      });
      const cachedStatic = runtime.find((p) => p.startsWith('/_next/static/css/')) ?? runtime.find((p) => p.startsWith('/_next/static/'));
      ctx.check(
        '运行时缓存记录了 /_next/static/* 静态资源，且不含 /api/* 或页面 HTML',
        runtime.length > 0 &&
          runtime.every(
            (p) => p.startsWith('/_next/static/') || p.startsWith('/icons/') || p === '/icon.svg' || p === '/apple-icon.png',
          ) &&
          !runtime.some((p) => p.startsWith('/api/')),
        `count=${runtime.length} sample=${cachedStatic}`,
      );

      // 离线：页面导航回退到离线页
      ctx.expectOfflineNoise = true;
      await context.setOffline(true);
      const offlineResponse = await page.goto(`${ctx.baseUrl}/help`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: '当前离线' }).waitFor({ timeout: 15_000 });
      const offlineInfo = await page.evaluate(() => {
        const main = document.querySelector('main');
        const style = main ? getComputedStyle(main) : null;
        return {
          heading: document.querySelector('h1')?.textContent ?? '',
          retryHref: document.querySelector('a')?.getAttribute('href') ?? '',
          display: style?.display ?? '',
          backgroundImage: style?.backgroundImage ?? '',
          minHeight: style?.minHeight ?? '',
        };
      });
      ctx.check(
        '断网后页面导航回退到离线页（/help → 当前离线，重试连接指向 /app）',
        offlineResponse?.status() === 200 && offlineInfo.heading === '当前离线' && offlineInfo.retryHref === '/app',
        JSON.stringify({ status: offlineResponse?.status(), heading: offlineInfo.heading, retryHref: offlineInfo.retryHref }),
      );
      ctx.check(
        '离线页内联样式生效（flex 布局 + 渐变背景，不依赖未缓存的样式表或脚本）',
        offlineInfo.display === 'flex' && /linear-gradient/.test(offlineInfo.backgroundImage) && offlineInfo.minHeight.length > 0,
        JSON.stringify({ display: offlineInfo.display, minHeight: offlineInfo.minHeight }),
      );
      await ctx.screenshot(page, 'pwa-offline-page.png');
      await page.goto(`${ctx.baseUrl}/app/assets`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: '当前离线' }).waitFor({ timeout: 10_000 });
      ctx.check('离线时访问需登录页面同样回退到离线页（/app/assets）', true);

      const offlineAsset = await page.evaluate(async (assetUrl) => {
        try {
          const response = await fetch(assetUrl);
          return { ok: response.ok, status: response.status, length: (await response.arrayBuffer()).byteLength };
        } catch (error) {
          return { ok: false, error: String(error) };
        }
      }, cachedStatic);
      ctx.check(
        '离线时 Service Worker 从缓存返回已缓存的静态资源',
        offlineAsset.ok && offlineAsset.status === 200 && offlineAsset.length > 0,
        JSON.stringify(offlineAsset),
      );
      const offlineApi = await page.evaluate(async () => {
        try {
          const response = await fetch('/api/health');
          return { ok: response.ok, status: response.status };
        } catch {
          return { failed: true };
        }
      });
      ctx.check('离线时 /api/* 不经 Service Worker 缓存（请求失败而非返回缓存）', offlineApi.failed === true, JSON.stringify(offlineApi));

      // 恢复在线：点击“重试连接”回到应用
      await context.setOffline(false);
      await page.getByRole('link', { name: '重试连接' }).click();
      await page.waitForURL('**/app', { timeout: 25_000 });
      await page.getByText('可用额度').first().waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      ctx.check('恢复在线后点击“重试连接”正常进入应用', true);
      ctx.expectOfflineNoise = false;

      const finalCaches = await page.evaluate(async () => {
        const keys = (await caches.keys()).sort();
        const out = {};
        for (const key of keys) {
          const cache = await caches.open(key);
          out[key] = (await cache.keys()).map((request) => new URL(request.url).pathname).sort();
        }
        return out;
      });
      const precacheFinal = finalCaches['mfaa-pwa-precache-v1'] ?? [];
      const runtimeFinal = finalCaches['mfaa-pwa-runtime-v1'] ?? [];
      ctx.check(
        '最终缓存仅含预缓存列表与静态资源（无页面 HTML、无 /api）',
        JSON.stringify(Object.keys(finalCaches)) === JSON.stringify(['mfaa-pwa-precache-v1', 'mfaa-pwa-runtime-v1']) &&
          JSON.stringify(precacheFinal) === JSON.stringify(EXPECTED_PRECACHE) &&
          runtimeFinal.every(
            (p) => p.startsWith('/_next/static/') || p.startsWith('/icons/') || p === '/icon.svg' || p === '/apple-icon.png',
          ),
        JSON.stringify({ caches: Object.keys(finalCaches), runtime: runtimeFinal.length }),
      );
      await ctx.screenshot(page, 'pwa-online-app.png');
    } finally {
      await context.close();
    }
  },
};
