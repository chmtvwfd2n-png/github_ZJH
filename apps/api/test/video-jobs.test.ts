import {
  TEXT_TO_VIDEO_TOOL_KEY,
  type AssetDto,
  type JobDetailDto,
  type JobDto,
  type JobEstimateResponse,
  type JobListResponse,
  type JobResultDto,
  type WorkDetailDto,
  type WorkListResponse,
} from '@mfaa/contracts';
import { JobService, JobWorker, type JobHandler, type StorageProvider } from '@mfaa/core';
import { createVideoToolHandlers, DbJobQueue, MockVideoProvider } from '@mfaa/integrations';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { APP_CONFIG, type AppConfig } from '../src/config';
import { PrismaService } from '../src/prisma.service';
import { STORAGE_PROVIDER } from '../src/storage.module';
import { authed, createTestApp, registerUser, type TestUser } from './helpers';

let app: NestFastifyApplication;
let prisma: PrismaService;
let config: AppConfig;
let queue: DbJobQueue;
let storage: StorageProvider;

const SECRET_PROMPT = '机密画面描述-春季新品主播手持产品展示细节-不应出现在日志-6b1e';
const VIDEO_INPUT = {
  prompt: SECRET_PROMPT,
  caption: '限时优惠进行中',
  style: 'product',
  aspectRatio: '16:9',
  durationSeconds: 6,
};

interface WorkerLog {
  event: string;
  data: Record<string, unknown>;
}

const binaryParser = (res: NodeJS.ReadableStream & { on: (event: string, cb: (chunk: Buffer) => void) => void }, callback: (err: Error | null, body: Buffer) => void): void => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

function fetchBinary(url: string): request.Test {
  return request(app.getHttpServer()).get(url).buffer(true).parse(binaryParser as never);
}

function makeVideoWorker(overrides: { handlers?: Map<string, JobHandler>; logs?: WorkerLog[]; maxJobsPerTick?: number } = {}): JobWorker {
  const jobService = new JobService(
    prisma,
    config,
    queue,
    {
      leaseTimeoutMs: 15_000,
      maxAttempts: 3,
      internalToolsEnabled: true,
      maxAssetsPerWorkspace: config.maxAssetsPerWorkspace,
      resultUrlTtlSeconds: config.signedUrlTtlSeconds,
    },
    storage,
  );
  const handlers = overrides.handlers ?? createVideoToolHandlers({ provider: new MockVideoProvider(storage) });
  return new JobWorker(queue, jobService, handlers, {
    leaseTimeoutMs: 15_000,
    heartbeatIntervalMs: 40,
    pollIntervalMs: 10,
    maxJobsPerTick: overrides.maxJobsPerTick ?? 20,
    logger: (event, data) => overrides.logs?.push({ event, data }),
    storage,
  });
}

function submitTool(user: TestUser, toolKey: string, input: unknown, extra: Record<string, unknown> = {}) {
  return authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs`).send({
    toolKey,
    input,
    clientRequestId: crypto.randomUUID(),
    ...extra,
  });
}

function estimateTool(user: TestUser, toolKey: string, input: unknown) {
  return authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs/estimate`).send({ toolKey, input });
}

async function balanceOf(workspaceId: string): Promise<number> {
  const account = await prisma.creditAccount.findUniqueOrThrow({ where: { workspaceId } });
  return account.available;
}

async function getDetail(user: TestUser, jobId: string): Promise<JobDetailDto> {
  return (await authed(app, user, 'get', `/api/v1/jobs/${jobId}`).expect(200)).body as JobDetailDto;
}

async function toolConsentCount(workspaceId: string): Promise<number> {
  return prisma.consentRecord.count({ where: { workspaceId, type: { notIn: ['TERMS', 'PRIVACY'] } } });
}

beforeAll(async () => {
  app = await createTestApp();
  prisma = app.get(PrismaService);
  config = app.get<AppConfig>(APP_CONFIG);
  queue = new DbJobQueue(prisma);
  storage = app.get<StorageProvider>(STORAGE_PROVIDER);
});

afterAll(async () => {
  await app.close();
});

describe('文生视频（Mock 全流程）', () => {
  it('预估按秒计价；参数非法被拒且不建任务、不扣费、不写授权确认记录', async () => {
    const user = await registerUser(app, { nickname: '文生视频用户' });

    const estimate = (await estimateTool(user, TEXT_TO_VIDEO_TOOL_KEY, VIDEO_INPUT).expect(200)).body as JobEstimateResponse;
    expect(estimate).toMatchObject({
      toolKey: TEXT_TO_VIDEO_TOOL_KEY,
      toolName: '文生视频',
      costCredits: 60,
      availableCredits: 200,
      sufficient: true,
      isDemo: true,
    });
    expect(((await estimateTool(user, TEXT_TO_VIDEO_TOOL_KEY, { ...VIDEO_INPUT, durationSeconds: 4 }).expect(200)).body as JobEstimateResponse).costCredits).toBe(40);
    expect(((await estimateTool(user, TEXT_TO_VIDEO_TOOL_KEY, { ...VIDEO_INPUT, durationSeconds: 8 }).expect(200)).body as JobEstimateResponse).costCredits).toBe(80);
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);

    const invalidInputs: unknown[] = [
      { ...VIDEO_INPUT, prompt: '   ' },
      { ...VIDEO_INPUT, prompt: '字'.repeat(301) },
      { ...VIDEO_INPUT, caption: '字'.repeat(41) },
      { ...VIDEO_INPUT, style: 'unknown' },
      { ...VIDEO_INPUT, aspectRatio: '4:3' },
      { ...VIDEO_INPUT, durationSeconds: 5 },
      { ...VIDEO_INPUT, durationSeconds: 10 },
      { ...VIDEO_INPUT, durationSeconds: '6' },
      { ...VIDEO_INPUT, extra: 'not-allowed' },
      {},
    ];
    for (const input of invalidInputs) {
      const submit = await submitTool(user, TEXT_TO_VIDEO_TOOL_KEY, input).expect(400);
      expect(submit.body.error.code).toBe('VALIDATION_ERROR');
      const est = await estimateTool(user, TEXT_TO_VIDEO_TOOL_KEY, input).expect(400);
      expect(est.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
  });

  it('提交扣费；Worker 合成带演示水印与元数据的 MP4；不写授权确认记录；列表与日志不含画面描述原文', async () => {
    const user = await registerUser(app, { nickname: '文生视频全流程用户' });
    const submitted = (await submitTool(user, TEXT_TO_VIDEO_TOOL_KEY, VIDEO_INPUT).expect(201)).body as JobDto;
    expect(submitted).toMatchObject({
      toolKey: TEXT_TO_VIDEO_TOOL_KEY,
      toolName: '文生视频',
      status: 'queued',
      isDemo: true,
      providerMode: 'MOCK',
      costCredits: 60,
      refunded: false,
      results: [],
    });
    expect(JSON.stringify(submitted)).not.toContain(SECRET_PROMPT);
    expect(JSON.stringify(submitted)).not.toContain('限时优惠进行中');
    expect(submitted.inputSummary).toEqual({
      promptLength: Array.from(SECRET_PROMPT).length,
      hasCaption: true,
      captionLength: 7,
      style: 'product',
      aspectRatio: '16:9',
      durationSeconds: 6,
    });
    expect(await balanceOf(user.workspaceId)).toBe(140);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
    const consumed = await prisma.creditLedger.findMany({ where: { workspaceId: user.workspaceId, jobId: submitted.id } });
    expect(consumed.map((row) => [row.type, row.amount, row.balanceAfter])).toEqual([['CONSUME', -60, 140]]);

    const logs: WorkerLog[] = [];
    const worker = makeVideoWorker({ logs });
    const tick = await worker.tick();
    expect(tick.processed).toBeGreaterThanOrEqual(1);

    const detail = await getDetail(user, submitted.id);
    expect(detail).toMatchObject({ status: 'succeeded', progress: 100, refunded: false, attempts: 1, errorCode: null });
    expect(detail.input).toEqual(VIDEO_INPUT);
    expect(detail.results).toHaveLength(1);

    const result = detail.results[0] as JobResultDto;
    expect(result).toMatchObject({
      sortIndex: 0,
      resultType: 'VIDEO',
      mimeType: 'video/mp4',
      width: 960,
      height: 540,
      durationMs: 6000,
      isDemo: true,
      savedAssetId: null,
      savedWorkId: null,
    });
    expect(result.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.video',
      style: 'product',
      aspectRatio: '16:9',
      durationSeconds: 6,
      fps: 12,
      hasCaption: true,
      captionLength: 7,
      hasAudio: false,
    });
    expect(result.urls.content).toContain('/api/v1/files/');
    expect(result.urls.thumbnail).toContain('/api/v1/files/');
    expect(result.urls.download).toContain('/api/v1/files/');

    const content = await fetchBinary(result.urls.content).expect(200);
    expect(content.headers['content-type']).toContain('video/mp4');
    const mp4 = content.body as Buffer;
    expect(mp4.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(mp4.includes(Buffer.from('moov'))).toBe(true);
    expect(mp4.includes(Buffer.from('avc1'))).toBe(true);
    expect(mp4.includes(Buffer.from('Mock'))).toBe(true);
    expect(mp4.includes(Buffer.from('非真实 AI 生成'))).toBe(true);

    const download = await fetchBinary(result.urls.download).expect(200);
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(download.headers['content-disposition']).toContain('filename');
    const thumb = await fetchBinary(result.urls.thumbnail as string).expect(200);
    expect(thumb.headers['content-type']).toContain('image/webp');

    const list = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?toolKey=text-to-video`).expect(200))
      .body as JobListResponse;
    const listItem = list.items.find((item) => item.id === submitted.id);
    expect(listItem?.results).toHaveLength(1);
    expect(listItem && 'input' in listItem).toBe(false);
    expect(JSON.stringify(list)).not.toContain(SECRET_PROMPT);
    expect(JSON.stringify(list)).not.toContain('限时优惠进行中');

    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: submitted.id } });
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({ status: 'succeeded', providerKey: 'mock.video', providerMode: 'MOCK', moderated: false });
    expect(invocations[0]?.paramsSummary).toContain('promptLength');
    expect(invocations[0]?.paramsSummary).not.toContain(SECRET_PROMPT);
    const events = await prisma.jobEvent.findMany({ where: { jobId: submitted.id } });
    expect(events.some((event) => event.status === 'succeeded' && event.progress === 100)).toBe(true);
    expect(events.some((event) => event.status === 'running' && (event.progress ?? 0) > 0)).toBe(true);
    const audits = await prisma.auditLog.findMany({ where: { resourceType: 'job', resourceId: submitted.id } });
    expect(audits.map((row) => row.action)).toEqual(expect.arrayContaining(['job.submit', 'job.succeeded']));
    const storedResults = await prisma.generationResult.findMany({ where: { jobId: submitted.id } });
    expect(storedResults).toHaveLength(1);
    for (const text of [
      JSON.stringify(events),
      JSON.stringify(audits),
      JSON.stringify(storedResults.map((row) => row.metaJson)),
      JSON.stringify(logs),
    ]) {
      expect(text).not.toContain(SECRET_PROMPT);
    }
    expect(logs.map((entry) => entry.event)).toEqual(expect.arrayContaining(['job.running', 'job.succeeded']));

    const outsider = await registerUser(app, { nickname: '外部用户' });
    await authed(app, outsider, 'get', `/api/v1/jobs/${submitted.id}`).expect(404);
  });

  it('重复的 clientRequestId 幂等返回同一任务，不重复扣费', async () => {
    const user = await registerUser(app, { nickname: '视频幂等用户' });
    const clientRequestId = crypto.randomUUID();
    const first = (
      await authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs`)
        .send({ toolKey: TEXT_TO_VIDEO_TOOL_KEY, input: VIDEO_INPUT, clientRequestId })
        .expect(201)
    ).body as JobDto;
    const second = (
      await authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs`)
        .send({ toolKey: TEXT_TO_VIDEO_TOOL_KEY, input: VIDEO_INPUT, clientRequestId })
        .expect(201)
    ).body as JobDto;
    expect(second.id).toBe(first.id);
    expect(await balanceOf(user.workspaceId)).toBe(140);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);

    await makeVideoWorker().tick();
  });
});

describe('文生视频结果的保存、作品库与重新生成', () => {
  it('保存到素材与作品：素材/作品 kind 为 VIDEO，带封面缩略图与时长；作品库可按类型与来源工具筛选', async () => {
    const user = await registerUser(app, { nickname: '视频保存用户' });
    const input = { prompt: '春季新品上市短片', style: 'fresh', aspectRatio: '9:16', durationSeconds: 4 };
    const job = (await submitTool(user, TEXT_TO_VIDEO_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(160);
    await makeVideoWorker().tick();
    const detail = await getDetail(user, job.id);
    expect(detail.status).toBe('succeeded');
    const result = detail.results[0] as JobResultDto;

    const saveAsset = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['ASSET'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    expect(saveAsset.savedAssetId).toBeTruthy();
    expect(saveAsset.savedWorkId).toBeNull();

    const asset = (await authed(app, user, 'get', `/api/v1/assets/${saveAsset.savedAssetId}`).expect(200)).body as AssetDto;
    expect(asset).toMatchObject({
      kind: 'VIDEO',
      mimeType: 'video/mp4',
      width: 540,
      height: 960,
      durationMs: 4000,
      source: 'GENERATION',
      category: 'GENERAL',
    });
    expect(asset.name).toContain('文生视频');
    expect(asset.name.endsWith('.mp4')).toBe(true);
    expect(asset.urls.thumbnail).toContain('/api/v1/files/');
    const assetContent = await fetchBinary(asset.urls.content).expect(200);
    expect(assetContent.headers['content-type']).toContain('video/mp4');
    const assetThumb = await fetchBinary(asset.urls.thumbnail as string).expect(200);
    expect(assetThumb.headers['content-type']).toContain('image/webp');
    expect(await balanceOf(user.workspaceId)).toBe(160);

    const saveWork = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['WORK'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    expect(saveWork.savedWorkId).toBeTruthy();
    expect(saveWork.savedAssetId).toBe(saveAsset.savedAssetId);
    const saveAgain = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['ASSET', 'WORK'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    expect(saveAgain).toEqual({ resultId: result.id, savedAssetId: saveAsset.savedAssetId, savedWorkId: saveWork.savedWorkId });

    const workId = saveWork.savedWorkId as string;
    const storedWork = await prisma.work.findUnique({ where: { id: workId }, include: { items: true } });
    expect(storedWork).toMatchObject({
      workspaceId: user.workspaceId,
      createdById: user.userId,
      kind: 'VIDEO',
      sourceJobId: job.id,
      coverAssetId: saveAsset.savedAssetId,
      title: '文生视频：春季新品上市短片',
    });
    expect(storedWork?.items).toHaveLength(1);

    const work = (await authed(app, user, 'get', `/api/v1/works/${workId}`).expect(200)).body as WorkDetailDto;
    expect(work).toMatchObject({
      kind: 'VIDEO',
      sourceToolKey: 'text-to-video',
      sourceToolName: '文生视频',
      isDemo: true,
      itemCount: 1,
    });
    expect(work.cover?.thumbnailUrl).toContain('/api/v1/files/');
    expect(work.items[0]).toMatchObject({ kind: 'VIDEO', mimeType: 'video/mp4' });

    const videoWorks = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?kind=VIDEO&toolKey=text-to-video`).expect(200))
      .body as WorkListResponse;
    expect(videoWorks.items.map((item) => item.id)).toEqual([workId]);
    const imageWorks = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?kind=IMAGE`).expect(200))
      .body as WorkListResponse;
    expect(imageWorks.items).toHaveLength(0);
  });

  it('重新生成（retryOfJobId）创建新任务并重新扣费；取消排队中的任务退回额度', async () => {
    const user = await registerUser(app, { nickname: '视频重新生成用户' });
    const first = (await submitTool(user, TEXT_TO_VIDEO_TOOL_KEY, { ...VIDEO_INPUT, durationSeconds: 4 }).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(160);
    await makeVideoWorker().tick();
    expect((await getDetail(user, first.id)).status).toBe('succeeded');

    const regenerated = (
      await submitTool(user, TEXT_TO_VIDEO_TOOL_KEY, { ...VIDEO_INPUT, durationSeconds: 4 }, { retryOfJobId: first.id }).expect(201)
    ).body as JobDto;
    expect(regenerated.id).not.toBe(first.id);
    expect(regenerated.retryOfJobId).toBe(first.id);
    expect(await balanceOf(user.workspaceId)).toBe(120);

    const cancelled = (await authed(app, user, 'post', `/api/v1/jobs/${regenerated.id}/cancel`).expect(200)).body as JobDto;
    expect(cancelled).toMatchObject({ status: 'cancelled', refunded: true });
    expect(await balanceOf(user.workspaceId)).toBe(160);
    const tick = await makeVideoWorker().tick();
    expect(tick.processed).toBe(0);
    const detail = await getDetail(user, regenerated.id);
    expect(detail).toMatchObject({ status: 'cancelled', refunded: true, results: [] });
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
  });

  it('真实模式（PROVIDER_MODE=real）下文生视频的预估与提交返回 503 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费', async () => {
    const user = await registerUser(app, { nickname: '视频真实模式用户' });
    const service = new JobService(
      prisma,
      config,
      queue,
      { leaseTimeoutMs: 5_000, maxAttempts: 3, internalToolsEnabled: true, maxAssetsPerWorkspace: 3, engineMode: 'real' },
      storage,
    );
    await expect(
      service.estimate(user.userId, user.workspaceId, { toolKey: TEXT_TO_VIDEO_TOOL_KEY, input: VIDEO_INPUT }),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: TEXT_TO_VIDEO_TOOL_KEY, input: VIDEO_INPUT, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });
});
