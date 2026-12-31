// E2E 公共工具：浏览器定位、页面与错误收集、API 辅助与常用交互（不依赖 @playwright/test，直接驱动本机 Edge/Chrome）。
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
export const ARTIFACTS_DIR = path.resolve(REPO_ROOT, 'e2e-artifacts');
export const FIXTURES_DIR = path.join(REPO_ROOT, 'e2e', 'fixtures');

/** 仓库内的 E2E 夹具（本地生成/录制的测试文件，不含第三方受版权保护内容） */
export const FIXTURES = {
  poster: path.join(FIXTURES_DIR, 'poster.png'),
  banner: path.join(FIXTURES_DIR, 'banner.png'),
  video: path.join(FIXTURES_DIR, 'video-fixture.mp4'),
};

const BROWSER_CANDIDATES = [
  process.env.BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

export function findBrowser() {
  // 优先级：BROWSER_PATH 显式指定 → playwright-core 自带 Chromium（CI 中通过 cli.js install chromium 安装）→ 系统 Edge/Chrome
  if (process.env.BROWSER_PATH && existsSync(process.env.BROWSER_PATH)) {
    return process.env.BROWSER_PATH;
  }
  try {
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) {
      return bundled;
    }
  } catch {
    // playwright-core 未安装浏览器时忽略
  }
  const executablePath = BROWSER_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!executablePath) {
    throw new Error('未找到可用的 Edge/Chrome/Chromium：请设置 BROWSER_PATH，或运行 node node_modules/playwright-core/cli.js install chromium');
  }
  return executablePath;
}

export async function launchBrowser() {
  return chromium.launch({ executablePath: findBrowser(), headless: process.env.E2E_HEADED !== '1' });
}

export function createSuiteContext({ browser, name, mode = 'dev' }) {
  return {
    browser,
    name,
    mode,
    baseUrl: BASE_URL,
    artifactsDir: ARTIFACTS_DIR,
    fixtures: FIXTURES,
    checks: [],
    errors: [],
    skipped: false,
    skipReason: null,
    /** 离线阶段允许网络失败类控制台噪音（用于 PWA 离线回退用例） */
    expectOfflineNoise: false,
    check(label, condition, detail = '') {
      const ok = Boolean(condition);
      this.checks.push({ label, ok, detail });
      console.log(`${ok ? 'PASS' : 'FAIL'} [${name}] ${label}${detail ? ` -- ${detail}` : ''}`);
      return ok;
    },
    skip(reason) {
      this.skipped = true;
      this.skipReason = reason;
    },
    async screenshot(page, filename, options = {}) {
      mkdirSync(ARTIFACTS_DIR, { recursive: true });
      const withoutAnimations = { animations: 'disabled', ...options };
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, filename), ...withoutAnimations });
    },
  };
}

/** 新建隔离的浏览器上下文与页面，并把控制台错误 / 页面异常收集到 suite ctx.errors；可传入 storageState 复用登录态（避免重复触发 auth 限流）；reducedMotion 模拟系统“减少动态效果”（'reduce' | 'no-preference'） */
export async function newPage(ctx, { label = 'page', width = 1440, height = 900, storageState, reducedMotion } = {}) {
  const context = await ctx.browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    ...(storageState ? { storageState } : {}),
    ...(reducedMotion ? { reducedMotion } : {}),
  });
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() !== 'error') {
      return;
    }
    const text = msg.text();
    if (ctx.expectOfflineNoise && /ERR_INTERNET_DISCONNECTED|Failed to fetch|Failed to load resource|net::ERR/i.test(text)) {
      return;
    }
    ctx.errors.push(`[${label}] console: ${text}`);
  });
  page.on('pageerror', (err) => {
    if (ctx.expectOfflineNoise && /Failed to fetch|NetworkError|Load failed|ERR_INTERNET_DISCONNECTED/i.test(err.message)) {
      return;
    }
    ctx.errors.push(`[${label}] pageerror: ${err.message}`);
  });
  return { context, page };
}

/** 在页面上下文内调用同源 /api/v1（经 Next 代理，携带 Cookie；非安全方法自动附带 X-CSRF-Token，与 Web 客户端一致） */
export async function api(page, method, apiPath, body) {
  return page.evaluate(
    async ({ method, apiPath, body }) => {
      const headers = body ? { 'Content-Type': 'application/json' } : {};
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
        const csrf = document.cookie
          .split('; ')
          .find((item) => item.startsWith('mfaa_csrf='))
          ?.split('=')[1];
        if (csrf) {
          headers['X-CSRF-Token'] = decodeURIComponent(csrf);
        }
      }
      const response = await fetch(`/api/v1${apiPath}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
      return { status: response.status, body: parsed };
    },
    { method, apiPath, body },
  );
}

export async function currentWorkspaceId(page) {
  const me = await api(page, 'GET', '/auth/me');
  return me.body.currentWorkspaceId;
}

export async function usageOf(page, workspaceId) {
  return (await api(page, 'GET', `/workspaces/${workspaceId}/usage`)).body;
}

export async function demoLogin(page, baseUrl = BASE_URL) {
  await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '演示账号一键登录' }).click();
  await page.waitForURL('**/app', { timeout: 25_000 });
  await page.getByText('可用额度').first().waitFor({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
}

export async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** 跳转并在超时内等待页面标题出现（按 level 1 优先，找不到时退回任意级别） */
export async function gotoAndWaitHeading(page, baseUrl, route, heading) {
  await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
  if (!heading) {
    return;
  }
  const levelOne = page.getByRole('heading', { name: heading, level: 1 }).first();
  try {
    await levelOne.waitFor({ timeout: 12_000 });
  } catch {
    await page.getByRole('heading', { name: heading }).first().waitFor({ timeout: 12_000 });
  }
}

/** 点击当前可见的“开始生成”提交按钮（桌面表单与手机底部吸附栏同时存在于 DOM） */
export async function clickSubmit(page) {
  await page.locator('button:has-text("开始生成") >> visible=true').first().click();
}

/** 等待任务完成并出现结果面板的“重新生成”按钮 */
export async function waitJobSucceeded(page, timeout = 90_000) {
  await page.getByRole('button', { name: '重新生成' }).waitFor({ timeout });
}

/** 等待可见的预估消耗包含指定点数 */
export async function waitEstimate(page, cost) {
  await page.locator(`text=/预计消耗\\s*${cost}/ >> visible=true`).first().waitFor({ timeout: 15_000 });
}

/** 等待预览弹窗内 video 加载元数据 */
export async function videoMeta(page, selector = '[role="dialog"] video') {
  await page.waitForFunction(
    (sel) => {
      const video = document.querySelector(sel);
      return Boolean(video) && video.readyState >= 1 && video.videoWidth > 0;
    },
    selector,
    { timeout: 20_000 },
  );
  return page.evaluate((sel) => {
    const video = document.querySelector(sel);
    return { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
  }, selector);
}

export async function playAndCheck(page, selector = '[role="dialog"] video') {
  await page.evaluate((sel) => {
    const video = document.querySelector(sel);
    video.muted = true;
    return video.play();
  }, selector);
  await page.waitForTimeout(900);
  return page.evaluate((sel) => document.querySelector(sel).currentTime, selector);
}

export async function closeDialog(page) {
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
}

/** 当前焦点元素的概要信息（含是否键盘聚焦 :focus-visible、可见焦点指示 outline / box-shadow、边界框与所在层级） */
export async function activeInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) {
      return { tag: 'BODY', id: '', role: null, text: '', placeholder: '', value: '', focusVisible: false, indicator: false, rectWidth: 0, rectHeight: 0, inDialog: false, inMenu: false, inMain: false, expanded: null };
    }
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const hasOutline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    const hasShadow = Boolean(style.boxShadow) && style.boxShadow !== 'none';
    return {
      tag: el.tagName,
      id: el.id || '',
      role: el.getAttribute('role'),
      text: (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      placeholder: el.getAttribute('placeholder') || '',
      value: 'value' in el ? String(el.value) : '',
      focusVisible: el.matches(':focus-visible'),
      indicator: hasOutline || hasShadow,
      rectWidth: Math.round(rect.width),
      rectHeight: Math.round(rect.height),
      inDialog: Boolean(el.closest('[role="dialog"]')),
      inMenu: Boolean(el.closest('[role="menu"]')),
      inMain: Boolean(el.closest('main')),
      expanded: el.getAttribute('aria-expanded'),
    };
  });
}

/** 弹窗内可聚焦元素数量（用于校验焦点陷阱与循环回到起点） */
export async function countDialogFocusables(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) {
      return 0;
    }
    const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(dialog.querySelectorAll(selector)).filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    }).length;
  });
}

export async function latestJob(page, workspaceId, toolKey) {
  const response = await api(page, 'GET', `/workspaces/${workspaceId}/jobs?toolKey=${encodeURIComponent(toolKey)}`);
  return response.body.items[0];
}

export async function jobDetail(page, jobId) {
  return (await api(page, 'GET', `/jobs/${jobId}`)).body;
}
