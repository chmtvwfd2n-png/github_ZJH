// 套件：核心创作流程（文生图 → 高清修复 → 视频反推提示词 → 混剪 → 数字人）与任务中心 / 作品库 / 再次创作
// 约定：从复位后的演示账号状态开始（200 点、0 素材 / 作品 / 任务），由 e2e/run.mjs 在运行前自动执行 pnpm e2e:reset。
import {
  api,
  clickSubmit,
  closeDialog,
  currentWorkspaceId,
  jobDetail,
  latestJob,
  newPage,
  usageOf,
  waitEstimate,
  waitJobSucceeded,
  videoMeta,
  playAndCheck,
} from '../lib/harness.mjs';

const REMIX_CAPTION = '夏日新品上市';

export default {
  name: 'generate',
  title: '核心创作流程（文生图 / 高清修复 / 视频反推提示词 / 混剪 / 数字人）',
  /** 需要演示账号处于复位状态（运行前由 e2e/run.mjs 自动执行 pnpm e2e:reset） */
  needsCleanState: true,
  async run(ctx) {
    const { context, page } = await newPage(ctx, { label: 'generate', width: 1440, height: 900 });
    try {
      await page.goto(`${ctx.baseUrl}/login`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: '演示账号一键登录' }).click();
      await page.waitForURL('**/app', { timeout: 25_000 });
      await page.getByText('可用额度').first().waitFor({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');

      const wsId = await currentWorkspaceId(page);
      const initialUsage = await usageOf(page, wsId);
      if (
        initialUsage.creditsAvailable !== 200 ||
        initialUsage.assetCount !== 0 ||
        initialUsage.workCount !== 0 ||
        initialUsage.jobCount !== 0
      ) {
        throw new Error(`演示数据未复位（期望 200 点 / 0 素材 / 0 作品 / 0 任务，实际 ${JSON.stringify(initialUsage)}）。请先运行 pnpm e2e:reset，或不设置 E2E_SKIP_RESET=1。`);
      }
      ctx.check('演示账号初始状态：200 点、0 素材 / 0 作品 / 0 任务', true);

      // ---------- 1) 文生图：生成 → 预览 → 存作品 ----------
      await page.goto(`${ctx.baseUrl}/app/text-to-image`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '文生图', level: 1 }).waitFor({ timeout: 15_000 });
      await page.fill('#text-to-image-prompt', '春季新品上市海报，清新紫色调，突出限时优惠');
      await page.selectOption('#aspect-ratio', '1:1');
      await waitEstimate(page, 10);
      await clickSubmit(page);
      await waitJobSucceeded(page);
      ctx.check('文生图：提交后 Worker 生成完成并展示结果面板', true);
      const t2iJob = await latestJob(page, wsId, 'text-to-image');
      const t2iDetail = await jobDetail(page, t2iJob.id);
      const t2iResult = t2iDetail.results[0] ?? {};
      ctx.check(
        '文生图：任务成功扣 10 点，1:1 演示图 1024×1024 PNG（mock.image）',
        t2iJob.status === 'succeeded' &&
          t2iJob.costCredits === 10 &&
          t2iResult.resultType === 'IMAGE' &&
          t2iResult.mimeType === 'image/png' &&
          t2iResult.width === 1024 &&
          t2iResult.height === 1024 &&
          t2iResult.meta?.provider === 'mock.image' &&
          t2iResult.meta?.mock === true,
        JSON.stringify({ cost: t2iJob.costCredits, w: t2iResult.width, h: t2iResult.height }),
      );
      await page.getByRole('button', { name: '预览' }).first().click();
      await page.getByRole('dialog').waitFor({ timeout: 10_000 });
      await page.waitForFunction(
        () => {
          const img = document.querySelector('[role="dialog"] img');
          return Boolean(img) && img.complete && img.naturalWidth > 0;
        },
        null,
        { timeout: 15_000 },
      );
      const t2iPreview = await page.evaluate(() => {
        const img = document.querySelector('[role="dialog"] img');
        return { w: img.naturalWidth, h: img.naturalHeight };
      });
      ctx.check('文生图：预览弹窗图片加载成功（1024×1024）', t2iPreview.w === 1024 && t2iPreview.h === 1024, JSON.stringify(t2iPreview));
      await closeDialog(page);
      await page.getByRole('button', { name: '存作品' }).click();
      await page.getByRole('button', { name: '已存作品' }).waitFor({ timeout: 15_000 });
      const afterT2i = await usageOf(page, wsId);
      ctx.check(
        '文生图：存作品后余额 190、素材 1、作品 1、任务 1',
        afterT2i.creditsAvailable === 190 && afterT2i.assetCount === 1 && afterT2i.workCount === 1 && afterT2i.jobCount === 1,
        JSON.stringify(afterT2i),
      );

      // ---------- 2) 高清修复：上传 poster.png → 2× 放大 → 预览 ----------
      await page.goto(`${ctx.baseUrl}/app/upscale`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '高清修复', level: 1 }).waitFor({ timeout: 15_000 });
      await page.setInputFiles('#reference-asset-upload', ctx.fixtures.poster);
      await waitEstimate(page, 10);
      await clickSubmit(page);
      await waitJobSucceeded(page);
      const upscaleJob = await latestJob(page, wsId, 'upscale');
      const upscaleDetail = await jobDetail(page, upscaleJob.id);
      const upscaleResult = upscaleDetail.results[0] ?? {};
      ctx.check(
        '高清修复：上传 poster.png 后 2× 放大为 1920×1440 PNG（mock.upscale，扣 10 点）',
        upscaleJob.status === 'succeeded' &&
          upscaleJob.costCredits === 10 &&
          upscaleResult.resultType === 'IMAGE' &&
          upscaleResult.mimeType === 'image/png' &&
          upscaleResult.width === 1920 &&
          upscaleResult.height === 1440 &&
          upscaleResult.meta?.provider === 'mock.upscale' &&
          upscaleResult.meta?.factor === 2,
        JSON.stringify({ cost: upscaleJob.costCredits, w: upscaleResult.width, h: upscaleResult.height }),
      );
      await page.getByRole('button', { name: '预览' }).first().click();
      await page.getByRole('dialog').waitFor({ timeout: 10_000 });
      await page.waitForFunction(
        () => {
          const img = document.querySelector('[role="dialog"] img');
          return Boolean(img) && img.complete && img.naturalWidth > 0;
        },
        null,
        { timeout: 15_000 },
      );
      const upscalePreview = await page.evaluate(() => {
        const img = document.querySelector('[role="dialog"] img');
        return { w: img.naturalWidth, h: img.naturalHeight };
      });
      ctx.check('高清修复：预览弹窗原图加载成功（1920×1440）', upscalePreview.w === 1920 && upscalePreview.h === 1440, JSON.stringify(upscalePreview));
      await closeDialog(page);
      const afterUpscale = await usageOf(page, wsId);
      ctx.check(
        '高清修复：余额 180、素材 2（新增上传 poster.png）、任务 2',
        afterUpscale.creditsAvailable === 180 && afterUpscale.assetCount === 2 && afterUpscale.jobCount === 2,
        JSON.stringify(afterUpscale),
      );

      // ---------- 3) 视频反推提示词：上传视频 → 模板文本 + 结果卡片 → 存作品 ----------
      await page.goto(`${ctx.baseUrl}/app/video-to-prompt`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '视频反推提示词', level: 1 }).waitFor({ timeout: 15_000 });
      await page.setInputFiles('#reference-asset-upload', ctx.fixtures.video);
      await waitEstimate(page, 15);
      await clickSubmit(page);
      await waitJobSucceeded(page);
      const panelText = await page.locator('main').innerText();
      ctx.check(
        '视频反推提示词：结果面板展示模板文本区块与“不解析视频画面、音频或字幕内容”说明',
        panelText.includes('反推提示词模板（结构化文本 · 模拟，不解析视频内容）') &&
          panelText.includes('【模拟反推｜非真实视频理解，不解析视频画面内容】') &&
          panelText.includes('复用目标：文生视频 · 分析重点：镜头与画面'),
      );
      const vpJob = await latestJob(page, wsId, 'video-to-prompt');
      const vpDetail = await jobDetail(page, vpJob.id);
      const vpResult = vpDetail.results[0] ?? {};
      ctx.check(
        '视频反推提示词：扣 15 点，结果 TEXT / 1080×1440 PNG 结果卡片 / textContent 模板（mock.video-prompt）',
        vpJob.status === 'succeeded' &&
          vpJob.costCredits === 15 &&
          vpResult.resultType === 'TEXT' &&
          vpResult.mimeType === 'image/png' &&
          vpResult.width === 1080 &&
          vpResult.height === 1440 &&
          typeof vpResult.textContent === 'string' &&
          vpResult.textContent.includes('【模拟反推｜非真实视频理解，不解析视频画面内容】') &&
          vpResult.meta?.provider === 'mock.video-prompt',
        JSON.stringify({ cost: vpJob.costCredits, w: vpResult.width, h: vpResult.height, type: vpResult.resultType }),
      );
      await page.getByRole('button', { name: '存作品' }).click();
      await page.getByRole('button', { name: '已存作品' }).waitFor({ timeout: 15_000 });
      const afterVp = await usageOf(page, wsId);
      ctx.check(
        '视频反推提示词：存作品后余额 165、素材 4（上传 2 + 结果卡片）、作品 2、任务 3',
        afterVp.creditsAvailable === 165 && afterVp.assetCount === 4 && afterVp.workCount === 2 && afterVp.jobCount === 3,
        JSON.stringify(afterVp),
      );
      const vpWorks = await api(page, 'GET', `/workspaces/${wsId}/works?kind=IMAGE&toolKey=video-to-prompt`);
      ctx.check(
        '视频反推提示词：作品库按图片 + 来源工具筛选得到“视频反推提示词作品”',
        vpWorks.body.items.length === 1 && vpWorks.body.items[0].title === '视频反推提示词作品',
        JSON.stringify(vpWorks.body.items.map((item) => item.title)),
      );

      // ---------- 4) 混剪：从素材库选择 poster.png + video-fixture.mp4 → 16:9 4 秒 → 播放 → 存作品 ----------
      await page.goto(`${ctx.baseUrl}/app/remix`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '混剪', level: 1 }).waitFor({ timeout: 15_000 });
      await page.getByRole('button', { name: '选择素材 poster.png' }).click();
      await page.getByRole('button', { name: '选择素材 video-fixture.mp4' }).click();
      await page.waitForFunction(
        () => document.querySelectorAll('ol[aria-label="已选素材（按片段顺序）"] li').length === 2,
        null,
        { timeout: 10_000 },
      );
      const selectedTexts = await page.locator('ol[aria-label="已选素材（按片段顺序）"] li').allInnerTexts();
      ctx.check(
        '混剪：从素材库选择 poster.png（图片）与 video-fixture.mp4（视频占位卡）成为片段 1/2',
        selectedTexts[0].includes('poster.png') && selectedTexts[1].includes('video-fixture.mp4') && selectedTexts[1].includes('占位卡，不解析画面'),
      );
      await page.selectOption('#rm-aspect-ratio', '16:9');
      await page.selectOption('#rm-duration', '4');
      await page.fill('#rm-caption', REMIX_CAPTION);
      await waitEstimate(page, 48);
      await clickSubmit(page);
      await waitJobSucceeded(page);
      const remixJob = await latestJob(page, wsId, 'remix');
      const remixDetail = await jobDetail(page, remixJob.id);
      const remixResult = remixDetail.results[0] ?? {};
      ctx.check(
        '混剪：扣 48 点，生成 960×540 / 4 秒无音轨 MP4（mock.remix，2 素材：1 图 1 视频）',
        remixJob.status === 'succeeded' &&
          remixJob.costCredits === 48 &&
          remixDetail.input?.caption === REMIX_CAPTION &&
          remixResult.resultType === 'VIDEO' &&
          remixResult.mimeType === 'video/mp4' &&
          remixResult.width === 960 &&
          remixResult.height === 540 &&
          remixResult.durationMs === 4000 &&
          remixResult.meta?.provider === 'mock.remix' &&
          remixResult.meta?.assetCount === 2 &&
          remixResult.meta?.imageCount === 1 &&
          remixResult.meta?.videoCount === 1 &&
          remixResult.meta?.hasAudio === false,
        JSON.stringify({ cost: remixJob.costCredits, w: remixResult.width, h: remixResult.height, meta: remixResult.meta?.provider }),
      );
      await page.getByRole('button', { name: '预览' }).first().click();
      await page.getByRole('dialog').waitFor({ timeout: 10_000 });
      const remixVideo = await videoMeta(page);
      const remixTime = await playAndCheck(page);
      ctx.check(
        '混剪：预览弹窗视频加载元数据（960×540、约 4 秒）并可实际播放',
        remixVideo.width === 960 && remixVideo.height === 540 && Math.abs(remixVideo.duration - 4) < 0.25 && remixTime > 0.2,
        JSON.stringify({ ...remixVideo, currentTime: remixTime }),
      );
      await closeDialog(page);
      await page.getByRole('button', { name: '存作品' }).click();
      await page.getByRole('button', { name: '已存作品' }).waitFor({ timeout: 15_000 });
      const afterRemix = await usageOf(page, wsId);
      ctx.check(
        '混剪：存作品后余额 117、素材 5（结果视频素材）、作品 3、任务 4',
        afterRemix.creditsAvailable === 117 && afterRemix.assetCount === 5 && afterRemix.workCount === 3 && afterRemix.jobCount === 4,
        JSON.stringify(afterRemix),
      );

      // ---------- 5) 数字人：填写文案 + 勾选授权 → 生成演示口播视频 → 预览播放 ----------
      await page.goto(`${ctx.baseUrl}/app/avatar`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '数字人', level: 1 }).waitFor({ timeout: 15_000 });
      await page.fill('#avatar-script', '春季新品上市，限时优惠进行中，欢迎来到直播间。');
      await page.check('#avatar-consent');
      await waitEstimate(page, 15);
      await clickSubmit(page);
      await waitJobSucceeded(page);
      const avatarJob = await latestJob(page, wsId, 'avatar');
      const avatarDetail = await jobDetail(page, avatarJob.id);
      const avatarResult = avatarDetail.results[0] ?? {};
      ctx.check(
        '数字人：勾选授权后生成 9:16 演示视频（mock.avatar，扣 15 点，无音轨）',
        avatarJob.status === 'succeeded' &&
          avatarJob.costCredits === 15 &&
          avatarDetail.input?.consentConfirmed === true &&
          avatarResult.resultType === 'VIDEO' &&
          avatarResult.width === 540 &&
          avatarResult.height === 960 &&
          avatarResult.meta?.provider === 'mock.avatar' &&
          avatarResult.meta?.hasAudio === false,
        JSON.stringify({ cost: avatarJob.costCredits, w: avatarResult.width, h: avatarResult.height }),
      );
      await page.getByRole('button', { name: '预览' }).first().click();
      await page.getByRole('dialog').waitFor({ timeout: 10_000 });
      const avatarVideo = await videoMeta(page);
      const avatarTime = await playAndCheck(page);
      ctx.check(
        '数字人：预览弹窗视频加载元数据（540×960）并可实际播放',
        avatarVideo.width === 540 && avatarVideo.height === 960 && avatarTime > 0.2,
        JSON.stringify({ ...avatarVideo, currentTime: avatarTime }),
      );
      await closeDialog(page);

      const finalUsage = await usageOf(page, wsId);
      ctx.check(
        '最终用量：余额 102、素材 5、作品 3、任务 5',
        finalUsage.creditsAvailable === 102 && finalUsage.assetCount === 5 && finalUsage.workCount === 3 && finalUsage.jobCount === 5,
        JSON.stringify(finalUsage),
      );

      // ---------- 任务中心摘要与来源工具筛选 ----------
      await page.goto(`${ctx.baseUrl}/app/jobs`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '任务中心', level: 1 }).waitFor({ timeout: 15_000 });
      const jobsText = await page.locator('main').innerText();
      ctx.check(
        '任务中心：显示各工具摘要（高清修复“放大 2× · 锐化”、视频反推“文生视频 · 镜头与画面”、混剪“2 个素材 · 16:9 · 4 秒 · 硬切”）',
        jobsText.includes('放大 2× · 锐化') && jobsText.includes('文生视频 · 镜头与画面') && jobsText.includes('2 个素材 · 16:9 · 4 秒 · 硬切'),
      );
      await page.getByLabel('按来源工具筛选').selectOption('remix');
      await page.waitForTimeout(700);
      const filteredJobsText = await page.locator('main').innerText();
      ctx.check(
        '任务中心：按来源工具=混剪筛选后仅显示混剪任务摘要',
        filteredJobsText.includes('2 个素材 · 16:9 · 4 秒 · 硬切') && !filteredJobsText.includes('放大 2× · 锐化'),
      );

      // ---------- 作品库：筛选、详情、再次创作预填 ----------
      const remixWorks = await api(page, 'GET', `/workspaces/${wsId}/works?kind=VIDEO&toolKey=remix`);
      const remixWork = remixWorks.body.items[0];
      ctx.check(
        '作品库接口：按视频 + 来源工具=混剪筛选得到“混剪作品”',
        remixWorks.body.items.length === 1 && remixWork?.title === '混剪作品' && remixWork?.sourceToolKey === 'remix',
        JSON.stringify(remixWorks.body.items.map((item) => item.title)),
      );
      await page.goto(`${ctx.baseUrl}/app/works`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '作品库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.getByLabel('按来源工具筛选').selectOption('remix');
      await page.getByLabel('按类型筛选').selectOption('VIDEO');
      await page.waitForTimeout(800);
      await page.locator(`main a[href="/app/works/${remixWork.id}"]`).first().click();
      await page.waitForURL(`**/app/works/${remixWork.id}`, { timeout: 15_000 });
      await page.getByRole('heading', { name: '混剪作品' }).first().waitFor({ timeout: 15_000 });
      ctx.check('作品库：筛选并进入“混剪作品”详情页', true);
      const recreate = page.getByRole('link', { name: /再次创作/ }).first();
      const recreateHref = await recreate.getAttribute('href');
      ctx.check('作品详情：“再次创作”链接指向 /app/remix?fromJob=来源任务', recreateHref === `/app/remix?fromJob=${remixJob.id}`, String(recreateHref));
      await recreate.click();
      await page.waitForURL('**/app/remix**', { timeout: 20_000 });
      await page.getByRole('heading', { name: '混剪', level: 1 }).waitFor({ timeout: 15_000 });
      await page.getByText('已载入来源作品/任务的参数').waitFor({ timeout: 15_000 });
      const prefilled = await page.locator('ol[aria-label="已选素材（按片段顺序）"] li').allInnerTexts();
      ctx.check(
        '再次创作：预填 16:9 / 4 秒 / 硬切 / 字幕并自动选中原顺序的 2 个素材',
        prefilled.length === 2 &&
          prefilled[0].includes('poster.png') &&
          prefilled[1].includes('video-fixture.mp4') &&
          (await page.inputValue('#rm-aspect-ratio')) === '16:9' &&
          (await page.inputValue('#rm-duration')) === '4' &&
          (await page.inputValue('#rm-transition')) === 'cut' &&
          (await page.inputValue('#rm-caption')) === REMIX_CAPTION,
        prefilled.map((item) => item.split('\n')[0]).join(','),
      );
      await waitEstimate(page, 48);
      ctx.check('再次创作：预填后预估可用（48 点，当前可用 102 点）', true);
      await ctx.screenshot(page, 'desktop-remix-recreate.png', { fullPage: true });
    } finally {
      await context.close();
    }
  },
};
