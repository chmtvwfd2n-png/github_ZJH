/* global document, window -- 以下 evaluate 回调在浏览器页面上下文中执行 */
// 可选的界面冒烟脚本：使用本机已安装的 Edge/Chrome（playwright-core，不下载浏览器）
// 运行前提：`pnpm dev` 已启动（Web: 3000, API: 4000），且 DEMO_MODE=true、已执行 db:seed。
// 用法：pnpm ui:smoke   或   BROWSER_PATH=... BASE_URL=http://localhost:3000 node scripts/ui-smoke.mjs
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright-core';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const OUT_DIR = process.env.UI_OUT_DIR ?? path.resolve(process.cwd(), '.ui-screenshots');

const CANDIDATES = [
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

const executablePath = CANDIDATES.find((candidate) => existsSync(candidate));
if (!executablePath) {
  console.error('未找到可用的 Edge/Chrome。请设置 BROWSER_PATH 后重试。');
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch({ executablePath, headless: true });
const errors = [];
const failures = [];

async function newPage(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'zh-CN' });
  const page = await ctx.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`[${width}] console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`[${width}] pageerror: ${err.message}`));
  return { ctx, page };
}

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

async function checkOverflow(page, label) {
  const value = await overflow(page);
  console.log(`${label}: horizontal overflow = ${value}px`);
  if (value > 0) failures.push(`${label} 存在横向溢出 ${value}px`);
}

async function demoLogin(page) {
  await page.getByRole('button', { name: '演示账号一键登录' }).click();
  await page.waitForURL('**/app', { timeout: 25_000 });
  await page.getByRole('heading', { name: /欢迎回来，演示用户|开始创作/ }).waitFor({ timeout: 15_000 });
  await page.getByText('可用额度').first().waitFor({ timeout: 15_000 });
  await page.waitForLoadState('networkidle');
}

async function visit(page, prefix, name, url, heading, fullPage = false) {
  await page.goto(`${BASE_URL}${url}`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: heading }).first().waitFor({ timeout: 12_000 });
  await page.screenshot({ path: path.join(OUT_DIR, `${prefix}-${name}.png`), fullPage });
  await checkOverflow(page, `${prefix} ${name}`);
}

try {
  // 桌面端 1440x900
  {
    const { ctx, page } = await newPage(1440, 900);
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT_DIR, 'desktop-login.png') });
    await demoLogin(page);
    await page.screenshot({ path: path.join(OUT_DIR, 'desktop-home.png') });
    await checkOverflow(page, 'desktop home');

    await visit(page, 'desktop', 'design', '/design', '设计 Token');
    await visit(page, 'desktop', 'plans', '/app/plans', '额度与套餐');
    await visit(page, 'desktop', 'settings', '/app/settings', '设置');
    await visit(page, 'desktop', 'help', '/help', '帮助中心');
    await visit(page, 'desktop', 'tool', '/app/text-to-image', '文生图');
    await visit(page, 'desktop', 'video-swap', '/app/video-swap', '视频换人');
    await ctx.close();
  }

  // 手机端：375 / 390 / 430 宽度
  for (const width of [375, 390, 430]) {
    const { ctx, page } = await newPage(width, 844);
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT_DIR, `mobile${width}-login.png`) });
    await demoLogin(page);
    await page.screenshot({ path: path.join(OUT_DIR, `mobile${width}-home.png`) });
    await checkOverflow(page, `mobile ${width} home`);
    const navVisible = await page.getByRole('navigation', { name: '底部导航' }).isVisible();
    console.log(`mobile ${width}: bottom nav visible = ${navVisible}`);
    if (!navVisible) failures.push(`mobile ${width} 底部导航不可见`);

    if (width === 390) {
      await visit(page, 'mobile390', 'me', '/app/me', '演示用户');
      await visit(page, 'mobile390', 'settings', '/app/settings', '设置', true);
      await visit(page, 'mobile390', 'plans', '/app/plans', '额度与套餐', true);
      await visit(page, 'mobile390', 'assets', '/app/assets', '素材库');
      await visit(page, 'mobile390', 'tool', '/app/avatar', '数字人');
      await visit(page, 'mobile390', 'help', '/help', '帮助中心');
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}

if (errors.length > 0) failures.push(`浏览器控制台/页面错误 ${errors.length} 条`);
console.log('console errors:', JSON.stringify(errors, null, 2));
console.log(`screenshots: ${OUT_DIR}`);
if (failures.length > 0) {
  console.error('UI smoke 失败：');
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log('UI smoke 通过：无横向溢出、无控制台错误、底部导航可见。');
