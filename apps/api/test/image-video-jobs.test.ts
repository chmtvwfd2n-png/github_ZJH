import {
  IMAGE_TO_VIDEO_TOOL_KEY,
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
import sharp from 'sharp';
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

const SECRET_PROMPT = '机密画面描述-让海报里的产品轻轻转动-不应出现在日志-9c4d';
const CAPTION = '限时优惠进行中';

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
  const handlers = overrides.handlers ?? createVideoToolHandlers({ prisma, provider: new MockVideoProvider(storage) });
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

/** 直接写入一个用于图生视频参考图的素材（图片或音频），避免重复走 multipart 上传 */
async function seedAsset(user: TestUser, options: { kind?: 'IMAGE' | 'AUDIO'; name?: string } = {}): Promise<{ id: string; bytes: Buffer }> {
  const kind = options.kind ?? 'IMAGE';
  const id = crypto.randomUUID();
  const bytes =
    kind === 'IMAGE'
      ? await sharp({ create: { width: 320, height: 240, channels: 3, background: { r: 236, g: 72, b: 153 } } })
          .composite([
            {
              input: Buffer.from('<svg width="320" height="240" xmlns="http://www.w3.org/2000/svg"><rect x="30" y="30" width="120" height="90" fill="#FDE68A"/><circle cx="240" cy="160" r="50" fill="#22D3EE"/></svg>'),
              left: 0,
              top: 0,
            },
          ])
          .png()
          .toBuffer()
      : Buffer.concat([Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1'), Buffer.alloc(32)]);
  const ext = kind === 'IMAGE' ? 'png' : 'wav';
  const key = `workspaces/${user.workspaceId}/assets/test/${id}/original.${ext}`;
  await storage.putBuffer(key, bytes, kind === 'IMAGE' ? 'image/png' : 'audio/wav');
  await prisma.asset.create({
    data: {
      id,
      workspaceId: user.workspaceId,
      uploaderId: user.userId,
      kind,
      originalName: options.name ?? (kind === 'IMAGE' ? '参考图.png' : '音频.wav'),
      mimeType: kind === 'IMAGE' ? 'image/png' : 'audio/wav',
      sizeBytes: bytes.length,
      storageKey: key,
      thumbnailKey: null,
      width: kind === 'IMAGE' ? 320 : null,
      height: kind === 'IMAGE' ? 240 : null,
      source: 'UPLOAD',
    },
  });
  return { id, bytes };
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

describe('图生视频（Mock 全流程）与参考图归属校验', () => {
  it('预估按秒计价；参考图不属于本空间、非图片、不存在或参数非法均被拒且不建任务、不扣费、不写授权记录', async () => {
    const user = await registerUser(app, { nickname: '图生视频用户' });
    const other = await registerUser(app, { nickname: '其他用户' });
    const reference = await seedAsset(user, { name: '产品海报.png' });
    const otherReference = await seedAsset(other);
    const audioAsset = await seedAsset(user, { kind: 'AUDIO' });
    const baseInput = {
      assetId: reference.id,
      prompt: SECRET_PROMPT,
      caption: CAPTION,
      motion: 0.8,
      style: 'fresh',
      aspectRatio: '16:9',
      durationSeconds: 4,
    };

    const estimate = (await estimateTool(user, IMAGE_TO_VIDEO_TOOL_KEY, baseInput).expect(200)).body as JobEstimateResponse;
    expect(estimate).toMatchObject({
      toolKey: IMAGE_TO_VIDEO_TOOL_KEY,
      toolName: '图生视频',
      costCredits: 60,
      availableCredits: 200,
      sufficient: true,
      isDemo: true,
    });
    expect(((await estimateTool(user, IMAGE_TO_VIDEO_TOOL_KEY, { ...baseInput, durationSeconds: 6 }).expect(200)).body as JobEstimateResponse).costCredits).toBe(90);
    expect(((await estimateTool(user, IMAGE_TO_VIDEO_TOOL_KEY, { ...baseInput, durationSeconds: 8 }).expect(200)).body as JobEstimateResponse).costCredits).toBe(120);
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);

    const rejectedInputs: unknown[] = [
      { ...baseInput, assetId: otherReference.id },
      { ...baseInput, assetId: crypto.randomUUID() },
      { ...baseInput, assetId: audioAsset.id },
      { ...baseInput, assetId: 'not-a-uuid' },
      { ...baseInput, motion: 0 },
      { ...baseInput, motion: 1.5 },
      { ...baseInput, prompt: '   ' },
      { ...baseInput, prompt: '字'.repeat(301) },
      { ...baseInput, caption: '字'.repeat(41) },
      { ...baseInput, style: 'nope' },
      { ...baseInput, aspectRatio: '4:3' },
      { ...baseInput, durationSeconds: 5 },
      { ...baseInput, extra: 'not-allowed' },
    ];
    for (const input of rejectedInputs) {
      const submit = await submitTool(user, IMAGE_TO_VIDEO_TOOL_KEY, input).expect(400);
      expect(submit.body.error.code).toBe('VALIDATION_ERROR');
      const est = await estimateTool(user, IMAGE_TO_VIDEO_TOOL_KEY, input).expect(400);
      expect(est.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);

    // 正常提交并执行
    const submitted = (await submitTool(user, IMAGE_TO_VIDEO_TOOL_KEY, baseInput).expect(201)).body as JobDto;
    expect(submitted).toMatchObject({
      toolKey: IMAGE_TO_VIDEO_TOOL_KEY,
      toolName: '图生视频',
      status: 'queued',
      isDemo: true,
      providerMode: 'MOCK',
      costCredits: 60,
      refunded: false,
      results: [],
    });
    expect(submitted.inputSummary).toEqual({
      promptLength: Array.from(SECRET_PROMPT).length,
      hasCaption: true,
      captionLength: 7,
      assetId: reference.id,
      motion: 0.8,
      style: 'fresh',
      aspectRatio: '16:9',
      durationSeconds: 4,
    });
    expect(JSON.stringify(submitted)).not.toContain(SECRET_PROMPT);
    expect(await balanceOf(user.workspaceId)).toBe(140);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);

    await makeVideoWorker().tick();
    const detail = await getDetail(user, submitted.id);
    expect(detail).toMatchObject({ status: 'succeeded', progress: 100, refunded: false, attempts: 1, errorCode: null });
    expect(detail.input).toEqual(baseInput);
    expect(detail.results).toHaveLength(1);
    const result = detail.results[0] as JobResultDto;
    expect(result).toMatchObject({
      resultType: 'VIDEO',
      mimeType: 'video/mp4',
      width: 960,
      height: 540,
      durationMs: 4000,
      isDemo: true,
    });
    expect(result.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.video',
      source: 'REFERENCE_IMAGE',
      motion: 0.8,
      style: 'fresh',
      aspectRatio: '16:9',
      durationSeconds: 4,
      fps: 12,
      hasCaption: true,
      captionLength: 7,
      hasAudio: false,
    });
    const content = await fetchBinary(result.urls.content).expect(200);
    expect(content.headers['content-type']).toContain('video/mp4');
    const mp4 = content.body as Buffer;
    expect(mp4.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(mp4.includes(Buffer.from('moov'))).toBe(true);
    expect(mp4.includes(Buffer.from('avc1'))).toBe(true);
    expect(mp4.includes(Buffer.from('Mock'))).toBe(true);
    expect(mp4.includes(Buffer.from('非真实 AI 生成'))).toBe(true);
    const thumb = await fetchBinary(result.urls.thumbnail as string).expect(200);
    expect(thumb.headers['content-type']).toContain('image/webp');

    const list = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?toolKey=image-to-video`).expect(200))
      .body as JobListResponse;
    const listItem = list.items.find((item) => item.id === submitted.id);
    expect(listItem?.results).toHaveLength(1);
    expect(listItem && 'input' in listItem).toBe(false);
    expect(JSON.stringify(list)).not.toContain(SECRET_PROMPT);
    expect(JSON.stringify(list)).not.toContain(CAPTION);
  });

  it('日志、事件、审计与结果元数据不含画面描述与字幕原文；非成员不可查看任务', async () => {
    const user = await registerUser(app, { nickname: '图生视频脱敏用户' });
    const reference = await seedAsset(user);
    const input = { assetId: reference.id, prompt: SECRET_PROMPT, caption: CAPTION, motion: 0.6, style: 'product', aspectRatio: '9:16', durationSeconds: 4 };
    const job = (await submitTool(user, IMAGE_TO_VIDEO_TOOL_KEY, input).expect(201)).body as JobDto;
    const logs: WorkerLog[] = [];
    await makeVideoWorker({ logs }).tick();

    const detail = await getDetail(user, job.id);
    expect(detail.status).toBe('succeeded');
    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: job.id } });
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({ status: 'succeeded', providerKey: 'mock.video', providerMode: 'MOCK', moderated: false });
    expect(invocations[0]?.paramsSummary).toContain('motion');
    expect(invocations[0]?.paramsSummary).not.toContain(SECRET_PROMPT);
    const events = await prisma.jobEvent.findMany({ where: { jobId: job.id } });
    const audits = await prisma.auditLog.findMany({ where: { resourceType: 'job', resourceId: job.id } });
    expect(audits.map((row) => row.action)).toEqual(expect.arrayContaining(['job.submit', 'job.succeeded']));
    const storedResults = await prisma.generationResult.findMany({ where: { jobId: job.id } });
    expect(storedResults).toHaveLength(1);
    for (const text of [JSON.stringify(events), JSON.stringify(audits), JSON.stringify(storedResults.map((row) => row.metaJson)), JSON.stringify(logs)]) {
      expect(text).not.toContain(SECRET_PROMPT);
      expect(text).not.toContain(CAPTION);
    }

    const outsider = await registerUser(app, { nickname: '外部用户' });
    await authed(app, outsider, 'get', `/api/v1/jobs/${job.id}`).expect(404);
  });

  it('任务执行前参考图被删除：以 REFERENCE_IMAGE_NOT_FOUND 永久失败并退回额度', async () => {
    const user = await registerUser(app, { nickname: '图生视频失效参考图用户' });
    const reference = await seedAsset(user);
    const input = { assetId: reference.id, prompt: '让海报动起来', motion: 0.6, style: 'product', aspectRatio: '9:16', durationSeconds: 4 };
    const job = (await submitTool(user, IMAGE_TO_VIDEO_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(140);

    // 删除参考图素材后再由 Worker 执行
    await authed(app, user, 'delete', `/api/v1/assets/${reference.id}`).expect(200);
    await makeVideoWorker().tick();

    const detail = await getDetail(user, job.id);
    expect(detail).toMatchObject({ status: 'failed', errorCode: 'REFERENCE_IMAGE_NOT_FOUND', refunded: true, results: [] });
    expect(detail.errorMessage).toContain('参考图');
    expect(await balanceOf(user.workspaceId)).toBe(200);
    const ledger = await prisma.creditLedger.findMany({ where: { workspaceId: user.workspaceId, jobId: job.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    expect(ledger.map((row) => [row.type, row.amount])).toEqual([
      ['CONSUME', -60],
      ['REFUND', 60],
    ]);
    expect(await prisma.generationResult.count({ where: { jobId: job.id } })).toBe(0);
  });
});

describe('图生视频结果的保存、作品库与重新生成', () => {
  it('保存到素材与作品：素材/作品 kind 为 VIDEO，作品标题取画面描述；作品库可按类型与来源工具筛选；重新生成扣费', async () => {
    const user = await registerUser(app, { nickname: '图生视频保存用户' });
    const reference = await seedAsset(user);
    const input = { assetId: reference.id, prompt: '让春季新品海报动起来', motion: 0.5, style: 'festival', aspectRatio: '1:1', durationSeconds: 4 };
    const job = (await submitTool(user, IMAGE_TO_VIDEO_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(140);
    await makeVideoWorker().tick();
    const detail = await getDetail(user, job.id);
    expect(detail.status).toBe('succeeded');
    const result = detail.results[0] as JobResultDto;
    expect(result).toMatchObject({ resultType: 'VIDEO', mimeType: 'video/mp4', width: 640, height: 640, durationMs: 4000 });
    expect(result.meta).toMatchObject({ source: 'REFERENCE_IMAGE', motion: 0.5, aspectRatio: '1:1', hasCaption: false });

    const saveAsset = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['ASSET'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    const asset = (await authed(app, user, 'get', `/api/v1/assets/${saveAsset.savedAssetId}`).expect(200)).body as AssetDto;
    expect(asset).toMatchObject({ kind: 'VIDEO', mimeType: 'video/mp4', width: 640, height: 640, durationMs: 4000, source: 'GENERATION' });
    expect(asset.name).toContain('图生视频');
    expect(asset.name.endsWith('.mp4')).toBe(true);
    expect(asset.urls.thumbnail).toContain('/api/v1/files/');

    const saveWork = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['WORK'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    const workId = saveWork.savedWorkId as string;
    expect(workId).toBeTruthy();
    const work = (await authed(app, user, 'get', `/api/v1/works/${workId}`).expect(200)).body as WorkDetailDto;
    expect(work).toMatchObject({
      kind: 'VIDEO',
      title: '图生视频：让春季新品海报动起来',
      sourceToolKey: 'image-to-video',
      sourceToolName: '图生视频',
      isDemo: true,
      itemCount: 1,
    });
    expect(work.items[0]).toMatchObject({ kind: 'VIDEO', mimeType: 'video/mp4' });
    const filtered = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?kind=VIDEO&toolKey=image-to-video`).expect(200))
      .body as WorkListResponse;
    expect(filtered.items.map((item) => item.id)).toEqual([workId]);

    const regenerated = (
      await submitTool(user, IMAGE_TO_VIDEO_TOOL_KEY, input, { retryOfJobId: job.id }).expect(201)
    ).body as JobDto;
    expect(regenerated).toMatchObject({ retryOfJobId: job.id, status: 'queued', costCredits: 60 });
    expect(await balanceOf(user.workspaceId)).toBe(80);
    await makeVideoWorker().tick();
    expect((await getDetail(user, regenerated.id)).status).toBe('succeeded');
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
  });

  it('真实模式（PROVIDER_MODE=real）下图生视频的预估与提交返回 503 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费', async () => {
    const user = await registerUser(app, { nickname: '图生视频真实模式用户' });
    const reference = await seedAsset(user);
    const input = { assetId: reference.id, prompt: '让海报动起来', motion: 0.6, style: 'product', aspectRatio: '9:16', durationSeconds: 4 };
    const service = new JobService(
      prisma,
      config,
      queue,
      { leaseTimeoutMs: 5_000, maxAttempts: 3, internalToolsEnabled: true, maxAssetsPerWorkspace: 3, engineMode: 'real' },
      storage,
    );
    await expect(
      service.estimate(user.userId, user.workspaceId, { toolKey: IMAGE_TO_VIDEO_TOOL_KEY, input }),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: IMAGE_TO_VIDEO_TOOL_KEY, input, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });
});
