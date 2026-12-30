// 套件：可访问性审计（axe-core，WCAG 2.0 / 2.1 / 2.2 A + AA）
// 只读浏览各主要页面（桌面 1440 + 手机 390），不创建任何数据；不依赖演示账号复位。
// 全量运行时排在 generate / media 之后，会额外审计“有数据态”的作品详情页、任务详情页与打开态弹窗（素材预览 / 素材编辑 / 删除素材确认 / 素材批量编辑 / 批量删除确认 / 作品详情预览 / 重命名 / 删除作品确认 / 结果预览 / 确认注销账户）；
// 独立运行且演示账号无素材/作品/任务数据时，数据态部分自动跳过并打印提示（确认注销账户弹窗不依赖数据，始终审计）。
import AxeBuilder from '@axe-core/playwright';

import { api, currentWorkspaceId, demoLogin, gotoAndWaitHeading, newPage, usageOf } from '../lib/harness.mjs';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const DESKTOP_PAGES = [
  ['/app', null],
  ['/app/text-to-image', '文生图'],
  ['/app/image-to-image', '图生图'],
  ['/app/avatar', '数字人'],
  ['/app/text-to-video', '文生视频'],
  ['/app/image-to-video', '图生视频'],
  ['/app/upscale', '高清修复'],
  ['/app/video-to-prompt', '视频反推提示词'],
  ['/app/remix', '混剪'],
  ['/app/assets', '素材库'],
  ['/app/works', '作品库'],
  ['/app/jobs', '任务中心'],
  ['/help', '帮助中心'],
  ['/app/plans', '额度与套餐'],
  ['/app/settings', '设置'],
];

const MOBILE_PAGES = [
  ['/app', null],
  ['/app/remix', '混剪'],
  ['/app/text-to-image', '文生图'],
  ['/app/assets', '素材库'],
  ['/app/works', '作品库'],
];

/** 未登录公共页面（桌面 1440）：注册页、用户协议、隐私政策与离线页 */
const PUBLIC_PAGES = [
  ['/register', '创建账号'],
  ['/legal/terms', '用户协议'],
  ['/legal/privacy', '隐私政策'],
  ['/offline', '当前离线'],
];

async function scan(ctx, page, label) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const violations = results.violations.map((item) => ({
    id: item.id,
    impact: item.impact ?? 'unknown',
    help: item.help,
    nodes: item.nodes.length,
    targets: item.nodes.slice(0, 4).map((node) => node.target.join(' ')),
  }));
  const detail = violations
    .map((item) => `${item.id}(${item.impact}×${item.nodes}): ${item.help} [${item.targets.join(' | ')}]`)
    .join(' ; ');
  ctx.check(`axe WCAG 2.1/2.2 A+AA：${label} 无违规`, violations.length === 0, detail || `passes=${results.passes.length}`);
}

export default {
  name: 'a11y',
  title: '可访问性审计（axe-core WCAG A/AA）',
  async run(ctx) {
    // 未登录的登录页
    const desktop = await newPage(ctx, { label: 'a11y-desktop', width: 1440, height: 900 });
    const page = desktop.page;
    try {
      await page.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '演示账号一键登录' }).waitFor({ timeout: 15_000 });
      await scan(ctx, page, '登录页 /login');

      // 其余未登录公共页面：注册页、用户协议、隐私政策、离线页
      for (const [route, heading] of PUBLIC_PAGES) {
        await gotoAndWaitHeading(page, ctx.baseUrl, route, heading);
        await page.waitForTimeout(250);
        await scan(ctx, page, `公共页面 ${route}（${heading}）`);
      }

      await demoLogin(page, ctx.baseUrl);
      for (const [route, heading] of DESKTOP_PAGES) {
        await gotoAndWaitHeading(page, ctx.baseUrl, route, heading);
        await page.waitForTimeout(250);
        await scan(ctx, page, `桌面 ${route}${heading ? `（${heading}）` : '（首页）'}`);
      }

      // 弹出层：工具选择弹窗与账户菜单
      await page.goto(`${ctx.baseUrl}/app`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '开始新的创作' }).first().click();
      await page.getByRole('dialog').waitFor({ timeout: 10_000 });
      await page.waitForTimeout(250);
      await scan(ctx, page, '桌面 /app 工具选择弹窗');
      await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
      await page.getByRole('button', { name: /账户菜单/ }).first().click();
      await page.getByRole('menu').waitFor({ timeout: 10_000 });
      await page.waitForTimeout(250);
      await scan(ctx, page, '桌面 /app 账户菜单');
      await page.keyboard.press('Escape');
      await page.getByRole('menu').waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined);

      // ---------- 数据态：作品详情页与各打开态弹窗 ----------
      const wsId = await currentWorkspaceId(page);
      const usage = await usageOf(page, wsId);
      const hasAssets = usage.assetCount > 0;
      const hasWorks = usage.workCount > 0;
      if (!hasAssets || !hasWorks) {
        console.log(
          `[e2e][a11y] 演示账号当前无数据（素材 ${usage.assetCount} / 作品 ${usage.workCount}），跳过数据态页面与弹窗审计；先运行 generate / media 套件或完整 pnpm e2e 可覆盖`,
        );
      }
      if (hasAssets) {
        await gotoAndWaitHeading(page, ctx.baseUrl, '/app/assets', '素材库');
        await page.waitForLoadState('networkidle');
        const previewTrigger = page.getByRole('button', { name: /^预览/ }).first();
        await previewTrigger.waitFor({ timeout: 10_000 });
        await previewTrigger.click();
        await page.getByRole('dialog').waitFor({ timeout: 10_000 });
        await page.waitForTimeout(400);
        await scan(ctx, page, '桌面 /app/assets 素材预览弹窗（数据态·打开态）');
        await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
        await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });

        // 列表视图下的素材编辑 / 删除素材确认 / 批量编辑 / 批量删除确认弹窗（只打开并关闭，不修改或删除数据）
        await page.getByRole('button', { name: '列表视图' }).click();
        await page.getByRole('button', { name: /^编辑 / }).first().waitFor({ timeout: 10_000 });
        await page.getByRole('button', { name: /^编辑 / }).first().click();
        await page.getByRole('dialog').waitFor({ timeout: 10_000 });
        await page.waitForTimeout(250);
        await scan(ctx, page, '桌面 素材编辑弹窗（数据态·打开态）');
        await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
        await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });

        await page.getByRole('button', { name: /^删除 / }).first().click();
        await page.getByRole('dialog').waitFor({ timeout: 10_000 });
        await page.waitForTimeout(250);
        await scan(ctx, page, '桌面 删除素材确认弹窗（数据态·打开态）');
        await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
        await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });

        await page.getByRole('button', { name: '批量选择', exact: true }).click();
        await page.getByRole('button', { name: /^选择 / }).first().click();
        await page.getByRole('button', { name: '批量编辑', exact: true }).click();
        await page.getByRole('dialog').waitFor({ timeout: 10_000 });
        await page.waitForTimeout(250);
        await scan(ctx, page, '桌面 素材批量编辑弹窗（数据态·打开态）');
        await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
        await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });

        await page.getByRole('button', { name: '批量删除', exact: true }).click();
        await page.getByRole('dialog').waitFor({ timeout: 10_000 });
        await page.waitForTimeout(250);
        await scan(ctx, page, '桌面 批量删除确认弹窗（数据态·打开态）');
        await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
        await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
        await page.getByRole('button', { name: '退出选择', exact: true }).click();
      }
      if (hasWorks) {
        await gotoAndWaitHeading(page, ctx.baseUrl, '/app/works', '作品库');
        await page.waitForLoadState('networkidle');
        const workHref = await page.evaluate(() => document.querySelector('main a[href^="/app/works/"]')?.getAttribute('href') ?? null);
        if (workHref) {
          await page.goto(`${ctx.baseUrl}${workHref}`, { waitUntil: 'networkidle' });
          await page.getByRole('button', { name: '重命名' }).waitFor({ timeout: 15_000 });
          await page.waitForLoadState('networkidle');
          await page.waitForTimeout(250);
          await scan(ctx, page, '桌面 作品详情页（数据态）');

          await page.getByRole('button', { name: '预览作品素材 1' }).click();
          await page.getByRole('dialog').waitFor({ timeout: 10_000 });
          await page.waitForTimeout(400);
          await scan(ctx, page, '桌面 作品详情预览弹窗（数据态·打开态）');
          await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
          await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });

          await page.getByRole('button', { name: '重命名' }).click();
          await page.getByRole('dialog').waitFor({ timeout: 10_000 });
          await page.waitForTimeout(250);
          await scan(ctx, page, '桌面 重命名弹窗（打开态）');
          await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
          await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });

          await page.getByRole('button', { name: '删除', exact: true }).click();
          await page.getByRole('dialog').waitFor({ timeout: 10_000 });
          await page.waitForTimeout(250);
          await scan(ctx, page, '桌面 删除作品确认弹窗（打开态）');
          await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
          await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
        }
      }
      if (usage.jobCount > 0) {
        const jobsResponse = await api(page, 'GET', `/workspaces/${wsId}/jobs`);
        const jobWithResults = (jobsResponse.body?.items ?? []).find((item) => Array.isArray(item.results) && item.results.length > 0);
        if (jobWithResults) {
          await page.goto(`${ctx.baseUrl}/app/jobs/${jobWithResults.id}`, { waitUntil: 'networkidle' });
          await page.getByRole('heading', { name: '任务详情', level: 1 }).waitFor({ timeout: 15_000 });
          await page.waitForLoadState('networkidle');
          await page.waitForTimeout(250);
          await scan(ctx, page, '桌面 任务详情页（数据态）');
          await page.getByRole('button', { name: /^预览结果 1/ }).first().click();
          await page.getByRole('dialog').waitFor({ timeout: 10_000 });
          await page.waitForTimeout(400);
          await scan(ctx, page, '桌面 任务详情结果预览弹窗（数据态·打开态）');
          await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
          await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
        } else {
          console.log('[e2e][a11y] 当前任务均无结果，跳过任务详情页与结果预览弹窗审计');
        }
      }
      // 确认注销账户弹窗不依赖数据，空态下同样审计（只打开并关闭，不输入、不提交）
      await gotoAndWaitHeading(page, ctx.baseUrl, '/app/settings', '设置');
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: '注销我的账户' }).click();
      await page.getByRole('dialog').waitFor({ timeout: 10_000 });
      await page.waitForTimeout(250);
      await scan(ctx, page, '桌面 确认注销账户弹窗（打开态）');
      await page.getByRole('dialog').getByRole('button', { name: '关闭' }).first().click();
      await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 8000 });
    } finally {
      await desktop.context.close();
    }

    // 手机 390 宽度
    const mobile = await newPage(ctx, { label: 'a11y-mobile', width: 390, height: 844 });
    const mp = mobile.page;
    try {
      await demoLogin(mp, ctx.baseUrl);
      for (const [route, heading] of MOBILE_PAGES) {
        await gotoAndWaitHeading(mp, ctx.baseUrl, route, heading);
        await mp.waitForTimeout(250);
        await scan(ctx, mp, `手机 390 ${route}${heading ? `（${heading}）` : '（首页）'}`);
      }
    } finally {
      await mobile.context.close();
    }
  },
};
