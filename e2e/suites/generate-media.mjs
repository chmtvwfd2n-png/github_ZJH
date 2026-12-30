// 套件：媒体类创作流程补齐（图生图 → 文生视频 → 图生视频），与 generate 套件互补覆盖全部 8 个 AI 工具的界面主流程
// 约定：需要演示账号处于复位状态（200 点、0 素材 / 作品 / 任务），由 e2e/run.mjs 在本套件运行前自动执行 pnpm e2e:reset。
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

const T2V_PROMPT = '春季新品上市短视频，动感节奏';
const T2V_CAPTION = '限时优惠进行中';
const I2I_PROMPT = '把海报换成国潮红金风格';
const I2V_PROMPT = '让海报里的产品轻轻转动';

export default {
  name: 'media',
  title: '媒体类创作流程（图生图 / 文生视频 / 图生视频）',
  /** 需要演示账号处于复位状态（运行前由 e2e/run.mjs 自动执行 pnpm e2e:reset） */
  needsCleanState: true,
  async run(ctx) {
    const { context, page } = await newPage(ctx, { label: 'media', width: 1440, height: 900 });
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

      // ---------- 1) 图生图：上传 poster.png → 重绘强度 0.6 → 预览 → 存作品 ----------
      await page.goto(`${ctx.baseUrl}/app/image-to-image`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '图生图', level: 1 }).waitFor({ timeout: 15_000 });
      await page.setInputFiles('#reference-asset-upload', ctx.fixtures.poster);
      await page.fill('#image-to-image-prompt', I2I_PROMPT);
      await waitEstimate(page, 15);
      await clickSubmit(page);
      await waitJobSucceeded(page);
      const i2iJob = await latestJob(page, wsId, 'image-to-image');
      const i2iDetail = await jobDetail(page, i2iJob.id);
      const i2iResult = i2iDetail.results[0] ?? {};
      ctx.check(
        '图生图：上传参考图后生成 1024×1024 PNG（mock.image，source=REFERENCE_IMAGE，strength 0.6，扣 15 点）',
        i2iJob.status === 'succeeded' &&
          i2iJob.costCredits === 15 &&
          i2iDetail.input?.prompt === I2I_PROMPT &&
          i2iDetail.input?.strength === 0.6 &&
          typeof i2iDetail.input?.assetId === 'string' &&
          i2iResult.resultType === 'IMAGE' &&
          i2iResult.mimeType === 'image/png' &&
          i2iResult.width === 1024 &&
          i2iResult.height === 1024 &&
          i2iResult.meta?.provider === 'mock.image' &&
          i2iResult.meta?.source === 'REFERENCE_IMAGE' &&
          i2iResult.meta?.strength === 0.6,
        JSON.stringify({ cost: i2iJob.costCredits, w: i2iResult.width, h: i2iResult.height, meta: i2iResult.meta?.source }),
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
      const i2iPreview = await page.evaluate(() => {
        const img = document.querySelector('[role="dialog"] img');
        return { w: img.naturalWidth, h: img.naturalHeight };
      });
      ctx.check('图生图：预览弹窗图片加载成功（1024×1024）', i2iPreview.w === 1024 && i2iPreview.h === 1024, JSON.stringify(i2iPreview));
      await closeDialog(page);
      await page.getByRole('button', { name: '存作品' }).click();
      await page.getByRole('button', { name: '已存作品' }).waitFor({ timeout: 15_000 });
      const afterI2i = await usageOf(page, wsId);
      ctx.check(
        '图生图：存作品后余额 185、素材 2（上传参考图 + 结果）、作品 1、任务 1',
        afterI2i.creditsAvailable === 185 && afterI2i.assetCount === 2 && afterI2i.workCount === 1 && afterI2i.jobCount === 1,
        JSON.stringify(afterI2i),
      );

      // ---------- 2) 文生视频：4 秒 16:9 清新生活 + 字幕 → 预览播放 → 存作品 ----------
      await page.goto(`${ctx.baseUrl}/app/text-to-video`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '文生视频', level: 1 }).waitFor({ timeout: 15_000 });
      await page.fill('#video-prompt', T2V_PROMPT);
      await page.fill('#video-caption', T2V_CAPTION);
      await page.selectOption('#video-style', 'fresh');
      await page.selectOption('#video-aspect', '16:9');
      await page.getByRole('button', { name: '4 秒 · 40 点' }).click();
      await waitEstimate(page, 40);
      await clickSubmit(page);
      await waitJobSucceeded(page);
      const t2vJob = await latestJob(page, wsId, 'text-to-video');
      const t2vDetail = await jobDetail(page, t2vJob.id);
      const t2vResult = t2vDetail.results[0] ?? {};
      ctx.check(
        '文生视频：960×540 / 4 秒无音轨 MP4（mock.video，style=fresh，含字幕，扣 40 点）',
        t2vJob.status === 'succeeded' &&
          t2vJob.costCredits === 40 &&
          t2vDetail.input?.style === 'fresh' &&
          t2vDetail.input?.aspectRatio === '16:9' &&
          t2vDetail.input?.durationSeconds === 4 &&
          t2vDetail.input?.caption === T2V_CAPTION &&
          t2vResult.resultType === 'VIDEO' &&
          t2vResult.mimeType === 'video/mp4' &&
          t2vResult.width === 960 &&
          t2vResult.height === 540 &&
          t2vResult.durationMs === 4000 &&
          t2vResult.meta?.provider === 'mock.video' &&
          t2vResult.meta?.style === 'fresh' &&
          t2vResult.meta?.hasCaption === true &&
          t2vResult.meta?.hasAudio === false,
        JSON.stringify({ cost: t2vJob.costCredits, w: t2vResult.width, h: t2vResult.height }),
      );
      await page.getByRole('button', { name: '预览' }).first().click();
      await page.getByRole('dialog').waitFor({ timeout: 10_000 });
      const t2vVideo = await videoMeta(page);
      const t2vTime = await playAndCheck(page);
      ctx.check(
        '文生视频：预览弹窗视频加载元数据（960×540、约 4 秒）并可实际播放',
        t2vVideo.width === 960 && t2vVideo.height === 540 && Math.abs(t2vVideo.duration - 4) < 0.25 && t2vTime > 0.2,
        JSON.stringify({ ...t2vVideo, currentTime: t2vTime }),
      );
      await closeDialog(page);
      await page.getByRole('button', { name: '存作品' }).click();
      await page.getByRole('button', { name: '已存作品' }).waitFor({ timeout: 15_000 });
      const afterT2v = await usageOf(page, wsId);
      ctx.check(
        '文生视频：存作品后余额 145、素材 3、作品 2、任务 2',
        afterT2v.creditsAvailable === 145 && afterT2v.assetCount === 3 && afterT2v.workCount === 2 && afterT2v.jobCount === 2,
        JSON.stringify(afterT2v),
      );

      // ---------- 3) 图生视频：上传 poster.png → 4 秒 16:9 科技感 + 字幕 → 预览播放 → 存作品 ----------
      await page.goto(`${ctx.baseUrl}/app/image-to-video`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '图生视频', level: 1 }).waitFor({ timeout: 15_000 });
      await page.setInputFiles('#reference-asset-upload', ctx.fixtures.poster);
      await page.fill('#i2v-prompt', I2V_PROMPT);
      await page.fill('#i2v-caption', T2V_CAPTION);
      await page.selectOption('#i2v-style', 'tech');
      await page.selectOption('#i2v-aspect', '16:9');
      await page.getByRole('button', { name: '4 秒 · 60 点' }).click();
      await waitEstimate(page, 60);
      await clickSubmit(page);
      await waitJobSucceeded(page);
      const i2vJob = await latestJob(page, wsId, 'image-to-video');
      const i2vDetail = await jobDetail(page, i2vJob.id);
      const i2vResult = i2vDetail.results[0] ?? {};
      ctx.check(
        '图生视频：960×540 / 4 秒无音轨 MP4（mock.video，source=REFERENCE_IMAGE，motion 0.6，style=tech，扣 60 点）',
        i2vJob.status === 'succeeded' &&
          i2vJob.costCredits === 60 &&
          i2vDetail.input?.prompt === I2V_PROMPT &&
          i2vDetail.input?.motion === 0.6 &&
          i2vDetail.input?.style === 'tech' &&
          i2vDetail.input?.aspectRatio === '16:9' &&
          i2vDetail.input?.durationSeconds === 4 &&
          typeof i2vDetail.input?.assetId === 'string' &&
          i2vResult.resultType === 'VIDEO' &&
          i2vResult.mimeType === 'video/mp4' &&
          i2vResult.width === 960 &&
          i2vResult.height === 540 &&
          i2vResult.durationMs === 4000 &&
          i2vResult.meta?.provider === 'mock.video' &&
          i2vResult.meta?.source === 'REFERENCE_IMAGE' &&
          i2vResult.meta?.motion === 0.6 &&
          i2vResult.meta?.style === 'tech' &&
          i2vResult.meta?.hasCaption === true &&
          i2vResult.meta?.hasAudio === false,
        JSON.stringify({ cost: i2vJob.costCredits, w: i2vResult.width, h: i2vResult.height, meta: i2vResult.meta?.source }),
      );
      await page.getByRole('button', { name: '预览' }).first().click();
      await page.getByRole('dialog').waitFor({ timeout: 10_000 });
      const i2vVideo = await videoMeta(page);
      const i2vTime = await playAndCheck(page);
      ctx.check(
        '图生视频：预览弹窗视频加载元数据（960×540、约 4 秒）并可实际播放',
        i2vVideo.width === 960 && i2vVideo.height === 540 && Math.abs(i2vVideo.duration - 4) < 0.25 && i2vTime > 0.2,
        JSON.stringify({ ...i2vVideo, currentTime: i2vTime }),
      );
      await closeDialog(page);
      await page.getByRole('button', { name: '存作品' }).click();
      await page.getByRole('button', { name: '已存作品' }).waitFor({ timeout: 15_000 });

      const finalUsage = await usageOf(page, wsId);
      ctx.check(
        '最终用量：余额 85、素材 5（2 次上传 + 3 个已保存结果）、作品 3、任务 3',
        finalUsage.creditsAvailable === 85 && finalUsage.assetCount === 5 && finalUsage.workCount === 3 && finalUsage.jobCount === 3,
        JSON.stringify(finalUsage),
      );

      // ---------- 作品库：按来源工具筛选各自的默认标题 ----------
      const i2iWorks = await api(page, 'GET', `/workspaces/${wsId}/works?kind=IMAGE&toolKey=image-to-image`);
      const t2vWorks = await api(page, 'GET', `/workspaces/${wsId}/works?kind=VIDEO&toolKey=text-to-video`);
      const i2vWorks = await api(page, 'GET', `/workspaces/${wsId}/works?kind=VIDEO&toolKey=image-to-video`);
      ctx.check(
        '作品库接口：图生图 / 文生视频 / 图生视频 各按类型 + 来源工具筛选到对应作品（标题取提示词）',
        i2iWorks.body.items.length === 1 &&
          i2iWorks.body.items[0].title === `图生图：${I2I_PROMPT}` &&
          i2iWorks.body.items[0].sourceJobId === i2iJob.id &&
          t2vWorks.body.items.length === 1 &&
          t2vWorks.body.items[0].title === `文生视频：${T2V_PROMPT}` &&
          t2vWorks.body.items[0].sourceJobId === t2vJob.id &&
          i2vWorks.body.items.length === 1 &&
          i2vWorks.body.items[0].title === `图生视频：${I2V_PROMPT}` &&
          i2vWorks.body.items[0].sourceJobId === i2vJob.id,
        JSON.stringify([i2iWorks.body.items[0]?.title, t2vWorks.body.items[0]?.title, i2vWorks.body.items[0]?.title]),
      );

      // ---------- 任务中心摘要 ----------
      await page.goto(`${ctx.baseUrl}/app/jobs`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '任务中心', level: 1 }).waitFor({ timeout: 15_000 });
      const jobsText = await page.locator('main').innerText();
      ctx.check(
        '任务中心：显示图生图“重绘强度 0.6”、文生视频“清新生活 · 16:9 · 4 秒”与“含字幕”、图生视频“科技感 · 16:9 · 4 秒 · 运动幅度 0.6”',
        jobsText.includes('重绘强度 0.6') &&
          jobsText.includes('清新生活 · 16:9 · 4 秒') &&
          jobsText.includes('含字幕') &&
          jobsText.includes('科技感 · 16:9 · 4 秒 · 运动幅度 0.6'),
      );
      await page.getByLabel('按来源工具筛选').selectOption('image-to-video');
      await page.waitForTimeout(700);
      const filteredJobsText = await page.locator('main').innerText();
      ctx.check(
        '任务中心：按来源工具=图生视频筛选后仅显示图生视频任务',
        filteredJobsText.includes('科技感 · 16:9 · 4 秒 · 运动幅度 0.6') && !filteredJobsText.includes('重绘强度 0.6'),
      );

      // ---------- 作品库页面：筛选并查看图生视频作品 ----------
      await page.goto(`${ctx.baseUrl}/app/works`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: '作品库', level: 1 }).waitFor({ timeout: 15_000 });
      await page.getByLabel('按来源工具筛选').selectOption('image-to-video');
      await page.getByLabel('按类型筛选').selectOption('VIDEO');
      await page.waitForTimeout(800);
      const worksText = await page.locator('main').innerText();
      ctx.check(
        '作品库页面：来源工具=图生视频 + 类型=视频 筛选出“图生视频：让海报里的产品轻轻转动”',
        worksText.includes(`图生视频：${I2V_PROMPT}`),
      );
      await ctx.screenshot(page, 'desktop-media-works.png');
    } finally {
      await context.close();
    }
  },
};
