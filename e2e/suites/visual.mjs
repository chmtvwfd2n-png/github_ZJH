// 套件：视觉回归（截图基线比对）
// 基线图存于 e2e/visual-baselines/（PNG + manifest.json）。要求演示账号处于复位后的空态（needsCleanState），
// 截取桌面 1440×900 与手机 390×844 首屏视口；动态日期时间文本用统一颜色遮罩。
// 基线与环境绑定：manifest 记录 platform / 浏览器版本；平台不一致时自动跳过（避免 Linux CI 与 Windows 渲染差异误报）。
// 更新基线：启动服务后运行 E2E_UPDATE_BASELINES=1 E2E_SUITES=visual corepack pnpm e2e。
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { REPO_ROOT, demoLogin, gotoAndWaitHeading, newPage } from '../lib/harness.mjs';
import { DATETIME_TEXT, PIXEL_THRESHOLD, VISUAL_MASK_COLOR, comparePng } from '../lib/visual.mjs';

export const BASELINES_DIR = path.join(REPO_ROOT, 'e2e', 'visual-baselines');
const MANIFEST_PATH = path.join(BASELINES_DIR, 'manifest.json');
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };

const DESKTOP_PAGES = [
  ['desktop-home', '/app', null],
  ['desktop-text-to-image', '/app/text-to-image', '文生图'],
  ['desktop-image-to-image', '/app/image-to-image', '图生图'],
  ['desktop-avatar', '/app/avatar', '数字人'],
  ['desktop-text-to-video', '/app/text-to-video', '文生视频'],
  ['desktop-image-to-video', '/app/image-to-video', '图生视频'],
  ['desktop-upscale', '/app/upscale', '高清修复'],
  ['desktop-video-to-prompt', '/app/video-to-prompt', '视频反推提示词'],
  ['desktop-remix', '/app/remix', '混剪'],
  ['desktop-assets', '/app/assets', '素材库'],
  ['desktop-works', '/app/works', '作品库'],
  ['desktop-jobs', '/app/jobs', '任务中心'],
  ['desktop-help', '/help', '帮助中心'],
  ['desktop-plans', '/app/plans', '额度与套餐'],
  ['desktop-settings', '/app/settings', '设置'],
];

const MOBILE_PAGES = [
  ['mobile-390-home', '/app', null],
  ['mobile-390-remix', '/app/remix', '混剪'],
  ['mobile-390-text-to-image', '/app/text-to-image', '文生图'],
  ['mobile-390-assets', '/app/assets', '素材库'],
];

/** 未登录公共页面（桌面 1440×900）：注册、用户协议、隐私政策、离线页 */
const PUBLIC_PAGES = [
  ['desktop-register', '/register', '创建账号'],
  ['desktop-legal-terms', '/legal/terms', '用户协议'],
  ['desktop-legal-privacy', '/legal/privacy', '隐私政策'],
  ['desktop-offline', '/offline', '当前离线'],
];

/** 基线清单中记录的截图项（route/viewport 仅作说明，比对以 PNG 文件为准） */
const SHOT_SPECS = [
  { name: 'desktop-login', route: '/login', viewport: DESKTOP_VIEWPORT, auth: false },
  ...PUBLIC_PAGES.map(([name, route]) => ({ name, route, viewport: DESKTOP_VIEWPORT, auth: false })),
  ...DESKTOP_PAGES.map(([name, route]) => ({ name, route, viewport: DESKTOP_VIEWPORT, auth: true })),
  { name: 'desktop-tool-picker', route: '/app（工具选择弹窗）', viewport: DESKTOP_VIEWPORT, auth: true, overlay: true },
  { name: 'desktop-account-menu', route: '/app（账户菜单）', viewport: DESKTOP_VIEWPORT, auth: true, overlay: true },
  { name: 'mobile-390-login', route: '/login', viewport: MOBILE_VIEWPORT, auth: false },
  ...MOBILE_PAGES.map(([name, route]) => ({ name, route, viewport: MOBILE_VIEWPORT, auth: true })),
];

function shotPath(name) {
  return path.join(BASELINES_DIR, `${name}.png`);
}

/** 等待字体、网络与过渡稳定，并把鼠标移离可交互元素，避免悬停态进入截图 */
async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForLoadState('networkidle');
  await page.mouse.move(2, 2);
  await page.waitForTimeout(300);
}

/** 首屏视口截图：禁用动画与文本光标，动态日期时间文本以统一颜色遮罩 */
async function capture(page) {
  return page.screenshot({
    animations: 'disabled',
    caret: 'hide',
    scale: 'css',
    mask: [page.getByText(DATETIME_TEXT)],
    maskColor: VISUAL_MASK_COLOR,
  });
}

async function captureAll(ctx) {
  const shots = new Map();
  const take = async (page, name) => {
    await settle(page);
    shots.set(name, await capture(page));
  };

  // 桌面 1440×900
  const desktop = await newPage(ctx, { label: 'visual-desktop', ...DESKTOP_VIEWPORT });
  try {
    const page = desktop.page;
    await page.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '演示账号一键登录' }).waitFor({ timeout: 15_000 });
    await take(page, 'desktop-login');

    // 其余未登录公共页面：注册页、用户协议、隐私政策、离线页
    for (const [name, route, heading] of PUBLIC_PAGES) {
      await gotoAndWaitHeading(page, ctx.baseUrl, route, heading);
      await page.getByText(heading, { exact: true }).first().waitFor({ timeout: 12_000 });
      await take(page, name);
    }

    await demoLogin(page, ctx.baseUrl);
    for (const [name, route, heading] of DESKTOP_PAGES) {
      await gotoAndWaitHeading(page, ctx.baseUrl, route, heading);
      if (heading) {
        await page.getByRole('heading', { name: heading }).first().waitFor({ timeout: 12_000 });
      }
      await take(page, name);
    }

    // 弹出层：工具选择弹窗 / 账户菜单
    await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '开始新的创作' }).first().click();
    await page.getByRole('dialog').waitFor({ timeout: 10_000 });
    await take(page, 'desktop-tool-picker');
    await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
    await page.getByRole('button', { name: /账户菜单/ }).first().click();
    await page.getByRole('menu').waitFor({ timeout: 10_000 });
    await take(page, 'desktop-account-menu');
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined);
  } finally {
    await desktop.context.close();
  }

  // 手机 390×844
  const mobile = await newPage(ctx, { label: 'visual-mobile', ...MOBILE_VIEWPORT });
  try {
    const mp = mobile.page;
    await mp.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
    await mp.getByRole('button', { name: '演示账号一键登录' }).waitFor({ timeout: 15_000 });
    await take(mp, 'mobile-390-login');

    await demoLogin(mp, ctx.baseUrl);
    for (const [name, route, heading] of MOBILE_PAGES) {
      await gotoAndWaitHeading(mp, ctx.baseUrl, route, heading);
      if (heading) {
        await mp.getByRole('heading', { name: heading }).first().waitFor({ timeout: 12_000 });
      }
      await take(mp, name);
    }
  } finally {
    await mobile.context.close();
  }

  return shots;
}

function updateBaselines(ctx, shots) {
  mkdirSync(BASELINES_DIR, { recursive: true });
  const names = new Set(shots.keys());
  for (const name of names) {
    writeFileSync(shotPath(name), shots.get(name));
  }
  // 清理已不在截图清单中的旧基线 PNG（manifest.json 除外）
  for (const file of readdirSync(BASELINES_DIR)) {
    if (file.endsWith('.png') && !names.has(file.slice(0, -4))) {
      rmSync(path.join(BASELINES_DIR, file));
    }
  }
  const manifest = {
    version: 1,
    platform: process.platform,
    arch: process.arch,
    browser: ctx.browser.version(),
    mode: ctx.mode,
    recordedAt: new Date().toISOString(),
    maskColor: VISUAL_MASK_COLOR,
    pixelThreshold: PIXEL_THRESHOLD,
    shots: SHOT_SPECS,
  };
  writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  ctx.check(
    `视觉基线已写入：共 ${shots.size} 张（platform=${process.platform}，浏览器 ${manifest.browser}，模式 ${ctx.mode}）`,
    true,
    '目录 e2e/visual-baselines/',
  );
}

function compareBaselines(ctx, shots) {
  if (!existsSync(MANIFEST_PATH)) {
    ctx.check('视觉回归基线清单存在', false, '缺少 e2e/visual-baselines/manifest.json，请运行 E2E_UPDATE_BASELINES=1 E2E_SUITES=visual corepack pnpm e2e 录制');
    return;
  }
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  for (const spec of SHOT_SPECS) {
    const name = spec.name;
    const actual = shots.get(name);
    if (!actual) {
      ctx.check(`视觉回归：${name} 已截取`, false, '未生成截图');
      continue;
    }
    if (!existsSync(shotPath(name))) {
      ctx.check(`视觉回归：${name} 基线存在`, false, `缺少 e2e/visual-baselines/${name}.png，请运行 E2E_UPDATE_BASELINES=1 重新录制`);
      continue;
    }
    const result = comparePng(readFileSync(shotPath(name)), actual);
    if (!result.ok) {
      mkdirSync(ctx.artifactsDir, { recursive: true });
      writeFileSync(path.join(ctx.artifactsDir, `visual-actual-${name}.png`), actual);
      if (result.diffPng) {
        writeFileSync(path.join(ctx.artifactsDir, `visual-diff-${name}.png`), result.diffPng);
      }
    }
    const detail = result.sameSize
      ? `diffPixels=${result.diffPixels}/${result.total}（${(result.diffRatio * 100).toFixed(3)}%，允许 ≤${result.allowance}）${result.ok ? '' : `；差异图 e2e-artifacts/visual-diff-${name}.png，当前截图 visual-actual-${name}.png`}`
      : `尺寸不一致：基线 ${result.baselineWidth}×${result.baselineHeight}，当前 ${result.width}×${result.height}`;
    ctx.check(
      `视觉回归：${name} 与基线一致（${result.width}×${result.height}）`,
      result.ok,
      detail,
    );
  }
  ctx.check(
    `视觉基线环境：${manifest.platform}/${manifest.browser}（当前 ${process.platform}/${ctx.browser.version()}）`,
    true,
    `录制于 ${manifest.recordedAt}，模式 ${manifest.mode}`,
  );
}

export default {
  name: 'visual',
  title: '视觉回归（截图基线比对）',
  needsCleanState: true,
  async run(ctx) {
    const update = process.env.E2E_UPDATE_BASELINES === '1';
    const force = process.env.E2E_VISUAL_FORCE === '1';
    if (!update && !force && existsSync(MANIFEST_PATH)) {
      const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
      if (manifest.platform !== process.platform) {
        ctx.skip(
          `视觉基线在 ${manifest.platform} 上录制（浏览器 ${manifest.browser}），当前平台 ${process.platform} 不做像素比对；请在当前平台运行 E2E_UPDATE_BASELINES=1 E2E_SUITES=visual corepack pnpm e2e 重新录制，或设 E2E_VISUAL_FORCE=1 强制比对`,
        );
        return;
      }
    }
    const shots = await captureAll(ctx);
    if (update) {
      updateBaselines(ctx, shots);
      return;
    }
    compareBaselines(ctx, shots);
  },
};
