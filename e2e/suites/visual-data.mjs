// 套件：数据态视觉回归（截图基线比对）
// 依赖 generateMedia（media）套件结束时的演示数据（素材 5 / 作品 3 / 任务 3 / 余额 85），全量运行时排在 generateMedia 之后、keyboardFormsData 之前；
// 只读：不创建、不修改、不删除数据。基线图存于 e2e/visual-baselines-data/（PNG + manifest.json），与空态 visual 套件分目录维护。
// 动态内容遮罩：日期时间文本（统一颜色）、素材名称（main p[title]）、作品详情素材名/任务编号（main span[title]）、“任务 xxxxxxxx”链接文本、
// 主内容区内全部图片（main img：Mock 生成图片/视频缩略图按随机 jobId 取装饰性随机种子，跨次运行画面不同，故遮罩只比对布局与文案）。
// 截图前还会把 DOM 文本中的 8 位十六进制随机片段统一替换为 00000000，避免随机字符宽度不同导致遮罩块与相邻布局抖动。
// 基线与环境绑定：manifest 记录 platform / 浏览器版本；平台不一致时自动跳过（Linux CI 与 Windows 渲染不同，避免误报）。
// 更新基线：启动服务后运行 E2E_UPDATE_BASELINES=1 E2E_SUITES=media,visual-data corepack pnpm e2e。
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { REPO_ROOT, api, currentWorkspaceId, demoLogin, gotoAndWaitHeading, newPage, usageOf } from '../lib/harness.mjs';
import { DATETIME_TEXT, PIXEL_THRESHOLD, VISUAL_MASK_COLOR, comparePng } from '../lib/visual.mjs';

export const DATA_BASELINES_DIR = path.join(REPO_ROOT, 'e2e', 'visual-baselines-data');
const MANIFEST_PATH = path.join(DATA_BASELINES_DIR, 'manifest.json');
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };

const SHOT_SPECS = [
  { name: 'desktop-assets-data', route: '/app/assets（数据态）', viewport: DESKTOP_VIEWPORT },
  { name: 'desktop-works-data', route: '/app/works（数据态）', viewport: DESKTOP_VIEWPORT },
  { name: 'desktop-jobs-data', route: '/app/jobs（数据态）', viewport: DESKTOP_VIEWPORT },
  { name: 'desktop-plans-data', route: '/app/plans（数据态）', viewport: DESKTOP_VIEWPORT },
  { name: 'desktop-work-detail', route: '/app/works/:id（图生图作品详情）', viewport: DESKTOP_VIEWPORT },
  { name: 'desktop-work-delete-dialog', route: '/app/works/:id（删除作品确认弹窗）', viewport: DESKTOP_VIEWPORT, overlay: true },
  { name: 'desktop-job-detail', route: '/app/jobs/:id（图生图任务详情）', viewport: DESKTOP_VIEWPORT },
  { name: 'desktop-asset-preview-dialog', route: '/app/assets（poster.png 预览弹窗）', viewport: DESKTOP_VIEWPORT, overlay: true },
  { name: 'mobile-390-assets-data', route: '/app/assets（数据态）', viewport: MOBILE_VIEWPORT },
  { name: 'mobile-390-works-data', route: '/app/works（数据态）', viewport: MOBILE_VIEWPORT },
];

function shotPath(name) {
  return path.join(DATA_BASELINES_DIR, `${name}.png`);
}

/** 等待字体、网络与图片加载稳定，并把鼠标移离可交互元素，避免悬停态进入截图 */
async function settle(page) {
  // 把 8 位十六进制随机片段（任务编号、生成素材名中的随机后缀）在 DOM 文本中统一替换为 00000000：
  // 仅影响截图时的显示文本，使遮罩块宽度与相邻布局在不同次生成间保持稳定（不修改任何数据）。
  await page.evaluate(() => {
    const root = document.querySelector('main') ?? document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      nodes.push(walker.currentNode);
    }
    for (const node of nodes) {
      if (node.nodeValue && /[0-9a-f]{8}/.test(node.nodeValue)) {
        node.nodeValue = node.nodeValue.replace(/[0-9a-f]{8}/g, '00000000');
      }
    }
  });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images)
        .filter((img) => !img.complete)
        .map((img) => new Promise((resolve) => {
          img.addEventListener('load', resolve, { once: true });
          img.addEventListener('error', resolve, { once: true });
          setTimeout(resolve, 5000);
        })),
    );
  });
  await page.waitForLoadState('networkidle');
  await page.mouse.move(2, 2);
  await page.waitForTimeout(300);
}

/** 首屏视口截图：禁用动画与文本光标；动态日期时间、随机素材名与任务编号用统一颜色遮罩 */
async function capture(page) {
  return page.screenshot({
    animations: 'disabled',
    caret: 'hide',
    scale: 'css',
    mask: [
      page.getByText(DATETIME_TEXT),
      page.locator('main p[title]'),
      page.locator('main span[title]'),
      page.getByText(/任务 [0-9a-f]{8}/),
      page.locator('main img'),
    ],
    maskColor: VISUAL_MASK_COLOR,
  });
}

async function captureAll(ctx) {
  const shots = new Map();
  const take = async (page, name) => {
    await settle(page);
    shots.set(name, await capture(page));
  };

  // 只登录一次：桌面上下文登录后把 storageState 复用给手机上下文（减少 auth 限流桶消耗）
  const desktop = await newPage(ctx, { label: 'visual-data-desktop', ...DESKTOP_VIEWPORT });
  let mobile = null;
  try {
    const page = desktop.page;
    await demoLogin(page, ctx.baseUrl);
    const wsId = await currentWorkspaceId(page);
    const usage = await usageOf(page, wsId);
    const ready = usage.assetCount === 5 && usage.workCount === 3 && usage.jobCount === 3 && usage.creditsAvailable === 85;
    ctx.check(
      '前置数据：media 套件结束时的演示数据（素材 5 / 作品 3 / 任务 3 / 余额 85）',
      ready,
      ready ? '' : `实际 素材 ${usage.assetCount} / 作品 ${usage.workCount} / 任务 ${usage.jobCount} / 余额 ${usage.creditsAvailable}；请先运行 generateMedia（media）套件或完整 pnpm e2e`,
    );
    if (!ready) {
      return { shots, ready: false };
    }
    const works = (await api(page, 'GET', `/workspaces/${wsId}/works?limit=50`)).body.items;
    const jobs = (await api(page, 'GET', `/workspaces/${wsId}/jobs`)).body.items;
    const workItem = works.find((item) => item.title.startsWith('图生图'));
    const jobItem = jobs.find((item) => item.toolKey === 'image-to-image');
    ctx.check(
      '数据态视觉前置数据：存在图生图作品与图生图任务（各 1 个）',
      Boolean(workItem && jobItem),
      `作品 ${works.length}（图生图=${Boolean(workItem)}）/ 任务 ${jobs.length}（图生图=${Boolean(jobItem)}）`,
    );
    if (!workItem || !jobItem) {
      return { shots, ready: false };
    }

    await gotoAndWaitHeading(page, ctx.baseUrl, '/app/assets', '素材库');
    await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
    await page.getByText(/共找到 5 个素材/).first().waitFor({ timeout: 10_000 });
    await take(page, 'desktop-assets-data');

    await gotoAndWaitHeading(page, ctx.baseUrl, '/app/works', '作品库');
    await page.getByRole('heading', { name: '作品库', level: 1 }).waitFor({ timeout: 15_000 });
    await page.getByText(/共找到 3 个作品/).first().waitFor({ timeout: 10_000 });
    await take(page, 'desktop-works-data');

    await gotoAndWaitHeading(page, ctx.baseUrl, '/app/jobs', '任务中心');
    await page.getByRole('heading', { name: '任务中心', level: 1 }).waitFor({ timeout: 15_000 });
    await page.locator('main').getByRole('link', { name: '图生图', exact: true }).first().waitFor({ timeout: 10_000 });
    await page.getByText(/提交于/).first().waitFor({ timeout: 10_000 });
    await take(page, 'desktop-jobs-data');

    await gotoAndWaitHeading(page, ctx.baseUrl, '/app/plans', '额度与套餐');
    await page.getByRole('heading', { name: '额度与套餐', level: 1 }).waitFor({ timeout: 15_000 });
    await page.getByRole('heading', { name: '额度流水' }).first().waitFor({ timeout: 10_000 });
    await take(page, 'desktop-plans-data');

    await page.goto(`${ctx.baseUrl}/app/works/${workItem.id}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '重命名' }).waitFor({ timeout: 15_000 });
    await take(page, 'desktop-work-detail');
    await page.getByRole('button', { name: '删除', exact: true }).click();
    await page.getByRole('dialog').waitFor({ timeout: 8000 });
    await take(page, 'desktop-work-delete-dialog');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });

    await page.goto(`${ctx.baseUrl}/app/jobs/${jobItem.id}`, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: '任务进度与结果' }).waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: /预览结果 1/ }).first().waitFor({ timeout: 10_000 });
    await take(page, 'desktop-job-detail');

    await gotoAndWaitHeading(page, ctx.baseUrl, '/app/assets', '素材库');
    await page.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: /poster\.png/ }).first().click();
    await page.getByRole('dialog').waitFor({ timeout: 8000 });
    await page.getByRole('dialog').locator('img').first().waitFor({ timeout: 8000 });
    await take(page, 'desktop-asset-preview-dialog');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });

    const storageState = await desktop.context.storageState();
    mobile = await newPage(ctx, { label: 'visual-data-mobile', ...MOBILE_VIEWPORT, storageState });
    const mp = mobile.page;
    await gotoAndWaitHeading(mp, ctx.baseUrl, '/app/assets', '素材库');
    await mp.getByRole('heading', { name: '素材库', level: 1 }).waitFor({ timeout: 15_000 });
    await mp.getByText(/共找到 5 个素材/).first().waitFor({ timeout: 10_000 });
    await take(mp, 'mobile-390-assets-data');

    await gotoAndWaitHeading(mp, ctx.baseUrl, '/app/works', '作品库');
    await mp.getByRole('heading', { name: '作品库', level: 1 }).waitFor({ timeout: 15_000 });
    await mp.getByText(/共找到 3 个作品/).first().waitFor({ timeout: 10_000 });
    await take(mp, 'mobile-390-works-data');
  } finally {
    await mobile?.context.close();
    await desktop.context.close();
  }
  return { shots, ready: true };
}

function updateBaselines(ctx, shots) {
  mkdirSync(DATA_BASELINES_DIR, { recursive: true });
  const names = new Set(shots.keys());
  for (const name of names) {
    writeFileSync(shotPath(name), shots.get(name));
  }
  for (const file of readdirSync(DATA_BASELINES_DIR)) {
    if (file.endsWith('.png') && !names.has(file.slice(0, -4))) {
      rmSync(path.join(DATA_BASELINES_DIR, file));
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
    masks: ['日期时间文本', 'main p[title]（素材名称）', 'main span[title]（作品素材名 / 任务编号）', '“任务 xxxxxxxx”链接文本', 'main img（Mock 随机装饰性画面）'],
    shots: SHOT_SPECS,
  };
  writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  ctx.check(
    `数据态视觉基线已写入：共 ${shots.size} 张（platform=${process.platform}，浏览器 ${manifest.browser}，模式 ${ctx.mode}）`,
    true,
    '目录 e2e/visual-baselines-data/',
  );
}

function compareBaselines(ctx, shots) {
  if (!existsSync(MANIFEST_PATH)) {
    ctx.check('数据态视觉回归基线清单存在', false, '缺少 e2e/visual-baselines-data/manifest.json');
    return;
  }
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  for (const spec of SHOT_SPECS) {
    const name = spec.name;
    const actual = shots.get(name);
    if (!actual) {
      ctx.check(`数据态视觉回归：${name} 已截取`, false, '未生成截图');
      continue;
    }
    if (!existsSync(shotPath(name))) {
      ctx.check(`数据态视觉回归：${name} 基线存在`, false, `缺少 e2e/visual-baselines-data/${name}.png，请运行 E2E_UPDATE_BASELINES=1 E2E_SUITES=media,visual-data corepack pnpm e2e 录制`);
      continue;
    }
    const result = comparePng(readFileSync(shotPath(name)), actual);
    if (!result.ok) {
      mkdirSync(ctx.artifactsDir, { recursive: true });
      writeFileSync(path.join(ctx.artifactsDir, `visual-data-actual-${name}.png`), actual);
      if (result.diffPng) {
        writeFileSync(path.join(ctx.artifactsDir, `visual-data-diff-${name}.png`), result.diffPng);
      }
    }
    const detail = result.sameSize
      ? `diffPixels=${result.diffPixels}/${result.total}（${(result.diffRatio * 100).toFixed(3)}%，允许 ≤${result.allowance}）${result.ok ? '' : `；差异图 e2e-artifacts/visual-data-diff-${name}.png，当前截图 visual-data-actual-${name}.png`}`
      : `尺寸不一致：基线 ${result.baselineWidth}×${result.baselineHeight}，当前 ${result.width}×${result.height}`;
    ctx.check(`数据态视觉回归：${name} 与基线一致（${result.width}×${result.height}）`, result.ok, detail);
  }
  ctx.check(
    `数据态视觉基线环境：${manifest.platform}/${manifest.browser}（当前 ${process.platform}/${ctx.browser.version()}）`,
    true,
    `录制于 ${manifest.recordedAt}，模式 ${manifest.mode}`,
  );
}

export default {
  name: 'visual-data',
  title: '数据态视觉回归（截图基线比对）',
  async run(ctx) {
    const update = process.env.E2E_UPDATE_BASELINES === '1';
    const force = process.env.E2E_VISUAL_FORCE === '1';
    if (!update && !force && existsSync(MANIFEST_PATH)) {
      const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
      if (manifest.platform !== process.platform) {
        ctx.skip(
          `数据态视觉基线在 ${manifest.platform} 上录制（浏览器 ${manifest.browser}），当前平台 ${process.platform} 不做像素比对；请在当前平台运行 E2E_UPDATE_BASELINES=1 E2E_SUITES=media,visual-data corepack pnpm e2e 重新录制，或设 E2E_VISUAL_FORCE=1 强制比对`,
        );
        return;
      }
    }

    const { shots, ready } = await captureAll(ctx);
    if (!ready) {
      return;
    }
    if (update) {
      updateBaselines(ctx, shots);
      return;
    }
    compareBaselines(ctx, shots);
  },
};
