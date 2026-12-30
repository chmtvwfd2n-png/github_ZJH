import {
  REMIX_TOOL_KEY,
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
import { createRemixToolHandlers, DbJobQueue, MockRemixProvider } from '@mfaa/integrations';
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

const binaryParser = (res: NodeJS.ReadableStream & { on: (event: string, cb: (chunk: Buffer) => void) => void }, callback: (err: Error | null, body: Buffer) => void): void => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

function fetchBinary(url: string): request.Test {
  return request(app.getHttpServer()).get(url).buffer(true).parse(binaryParser as never);
}

function makeRemixWorker(overrides: { handlers?: Map<string, JobHandler> } = {}): JobWorker {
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
  const handlers = overrides.handlers ?? createRemixToolHandlers({ prisma, provider: new MockRemixProvider(storage) });
  return new JobWorker(queue, jobService, handlers, {
    leaseTimeoutMs: 15_000,
    heartbeatIntervalMs: 40,
    pollIntervalMs: 10,
    maxJobsPerTick: 20,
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

/** 直接写入一个用于混剪的素材（图片/视频/音频），避免重复走 multipart 上传 */
async function seedAsset(user: TestUser, options: { kind?: 'IMAGE' | 'VIDEO' | 'AUDIO'; name?: string } = {}): Promise<{ id: string }> {
  const kind = options.kind ?? 'IMAGE';
  const id = crypto.randomUUID();
  let bytes: Buffer;
  if (kind === 'IMAGE') {
    bytes = await sharp({ create: { width: 240, height: 180, channels: 3, background: { r: 236, g: 72, b: 153 } } })
      .composite([
        {
          input: Buffer.from('<svg width="240" height="180" xmlns="http://www.w3.org/2000/svg"><rect x="20" y="20" width="90" height="70" fill="#FDE68A"/><circle cx="180" cy="120" r="40" fill="#22D3EE"/></svg>'),
          left: 0,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
  } else if (kind === 'VIDEO') {
    bytes = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(256)]);
  } else {
    bytes = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.alloc(128)]);
  }
  const ext = kind === 'IMAGE' ? 'png' : kind === 'VIDEO' ? 'mp4' : 'mp3';
  const mimeType = kind === 'IMAGE' ? 'image/png' : kind === 'VIDEO' ? 'video/mp4' : 'audio/mpeg';
  const key = `workspaces/${user.workspaceId}/assets/test/${id}/original.${ext}`;
  await storage.putBuffer(key, bytes, mimeType);
  await prisma.asset.create({
    data: {
      id,
      workspaceId: user.workspaceId,
      uploaderId: user.userId,
      kind,
      originalName: options.name ?? (kind === 'IMAGE' ? '门店门头.png' : kind === 'VIDEO' ? '探店片段.mp4' : '背景音乐.mp3'),
      mimeType,
      sizeBytes: bytes.length,
      storageKey: key,
      thumbnailKey: null,
      width: kind === 'IMAGE' ? 240 : null,
      height: kind === 'IMAGE' ? 180 : null,
      durationMs: null,
      source: 'UPLOAD',
    },
  });
  return { id };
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

describe('混剪（Mock 全流程）与素材归属校验', () => {
  it('预估按总时长 12 点/秒（48/72/96）；素材不足/过多/重复/非本空间/音频/不存在或参数非法均被拒且不建任务、不扣费、不写授权记录', async () => {
    const user = await registerUser(app, { nickname: '混剪用户' });
    const other = await registerUser(app, { nickname: '其他用户' });
    const imageA = await seedAsset(user, { kind: 'IMAGE', name: '门店门头.png' });
    const imageB = await seedAsset(user, { kind: 'IMAGE', name: '产品特写.png' });
    const video = await seedAsset(user, { kind: 'VIDEO', name: '探店片段.mp4' });
    const audio = await seedAsset(user, { kind: 'AUDIO' });
    const otherImage = await seedAsset(other);
    const baseInput = { assetIds: [imageA.id, video.id], aspectRatio: '16:9', durationSeconds: 6, transition: 'cut' };

    for (const [durationSeconds, expectedCost] of [
      [4, 48],
      [6, 72],
      [8, 96],
    ] as const) {
      const estimate = (await estimateTool(user, REMIX_TOOL_KEY, { ...baseInput, durationSeconds }).expect(200))
        .body as JobEstimateResponse;
      expect(estimate).toMatchObject({
        toolKey: REMIX_TOOL_KEY,
        toolName: '混剪',
        costCredits: expectedCost,
        availableCredits: 200,
        sufficient: true,
        isDemo: true,
      });
    }
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);

    const rejectedInputs: unknown[] = [
      { ...baseInput, assetIds: [imageA.id] },
      { ...baseInput, assetIds: [imageA.id, imageA.id] },
      {
        ...baseInput,
        assetIds: [imageA.id, imageB.id, video.id, imageA.id, imageB.id, video.id, imageA.id],
      },
      { ...baseInput, assetIds: [imageA.id, otherImage.id] },
      { ...baseInput, assetIds: [imageA.id, crypto.randomUUID()] },
      { ...baseInput, assetIds: [imageA.id, audio.id] },
      { ...baseInput, assetIds: [imageA.id, 'not-a-uuid'] },
      { ...baseInput, aspectRatio: '4:3' },
      { ...baseInput, durationSeconds: 5 },
      { ...baseInput, transition: 'wipe' },
      { ...baseInput, caption: '字'.repeat(41) },
      { ...baseInput, extra: 'not-allowed' },
      {},
    ];
    for (const input of rejectedInputs) {
      const submit = await submitTool(user, REMIX_TOOL_KEY, input).expect(400);
      expect(submit.body.error.code).toBe('VALIDATION_ERROR');
      const est = await estimateTool(user, REMIX_TOOL_KEY, input).expect(400);
      expect(est.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
  });

  it('提交扣费并合成演示视频（图片镜头运动 + 视频占位卡）；列表不含 input；非成员不可查看任务', async () => {
    const user = await registerUser(app, { nickname: '混剪全流程用户' });
    const image = await seedAsset(user, { kind: 'IMAGE', name: '门店门头.png' });
    const video = await seedAsset(user, { kind: 'VIDEO', name: '探店片段.mp4' });
    const input = {
      assetIds: [image.id, video.id],
      aspectRatio: '16:9',
      durationSeconds: 6,
      transition: 'fade',
      caption: '限时优惠进行中',
    };
    const submitted = (await submitTool(user, REMIX_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(submitted).toMatchObject({
      toolKey: REMIX_TOOL_KEY,
      toolName: '混剪',
      status: 'queued',
      isDemo: true,
      providerMode: 'MOCK',
      costCredits: 72,
      refunded: false,
      results: [],
    });
    expect(submitted.inputSummary).toEqual({
      assetCount: 2,
      aspectRatio: '16:9',
      durationSeconds: 6,
      transition: 'fade',
      hasCaption: true,
      captionLength: 7,
    });
    expect(JSON.stringify(submitted.inputSummary)).not.toContain('限时优惠进行中');
    expect(await balanceOf(user.workspaceId)).toBe(128);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);

    await makeRemixWorker().tick();
    const detail = await getDetail(user, submitted.id);
    expect(detail).toMatchObject({ status: 'succeeded', progress: 100, refunded: false, attempts: 1, errorCode: null });
    expect(detail.input).toEqual(input);
    expect(detail.results).toHaveLength(1);
    const result = detail.results[0] as JobResultDto;
    expect(result).toMatchObject({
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
      provider: 'mock.remix',
      assetCount: 2,
      imageCount: 1,
      videoCount: 1,
      aspectRatio: '16:9',
      durationSeconds: 6,
      transition: 'fade',
      transitionLabel: '淡入淡出（叠化）',
      fps: 12,
      hasAudio: false,
    });

    const content = await fetchBinary(result.urls.content).expect(200);
    expect(content.headers['content-type']).toContain('video/mp4');
    const mp4 = content.body as Buffer;
    expect(mp4.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(mp4.includes(Buffer.from('moov'))).toBe(true);
    expect(mp4.includes(Buffer.from('avc1'))).toBe(true);
    expect(mp4.includes(Buffer.from('mp4a'))).toBe(false);
    expect(mp4.includes(Buffer.from('Mock'))).toBe(true);
    expect(mp4.length).toBeGreaterThan(5_000);
    const download = await fetchBinary(result.urls.download).expect(200);
    expect(download.headers['content-disposition']).toContain('attachment');
    const thumb = await fetchBinary(result.urls.thumbnail as string).expect(200);
    expect(thumb.headers['content-type']).toContain('image/webp');

    const list = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?toolKey=remix`).expect(200))
      .body as JobListResponse;
    const listItem = list.items.find((item) => item.id === submitted.id);
    expect(listItem?.results).toHaveLength(1);
    expect(listItem && 'input' in listItem).toBe(false);

    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: submitted.id } });
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({ status: 'succeeded', providerKey: 'mock.remix', providerMode: 'MOCK', moderated: false });

    const outsider = await registerUser(app, { nickname: '外部用户' });
    await authed(app, outsider, 'get', `/api/v1/jobs/${submitted.id}`).expect(404);
  });

  it('任务执行前素材被删除：以 REFERENCE_ASSET_NOT_FOUND 永久失败并退回额度', async () => {
    const user = await registerUser(app, { nickname: '混剪失效素材用户' });
    const image = await seedAsset(user);
    const video = await seedAsset(user, { kind: 'VIDEO' });
    const input = { assetIds: [image.id, video.id], aspectRatio: '9:16', durationSeconds: 4, transition: 'cut' };
    const job = (await submitTool(user, REMIX_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(152);

    await authed(app, user, 'delete', `/api/v1/assets/${video.id}`).expect(200);
    await makeRemixWorker().tick();

    const detail = await getDetail(user, job.id);
    expect(detail).toMatchObject({ status: 'failed', errorCode: 'REFERENCE_ASSET_NOT_FOUND', refunded: true, results: [] });
    expect(detail.errorMessage).toContain('素材');
    expect(await balanceOf(user.workspaceId)).toBe(200);
    const ledger = await prisma.creditLedger.findMany({ where: { workspaceId: user.workspaceId, jobId: job.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    expect(ledger.map((row) => [row.type, row.amount])).toEqual([
      ['CONSUME', -48],
      ['REFUND', 48],
    ]);
    expect(await prisma.generationResult.count({ where: { jobId: job.id } })).toBe(0);
  });
});

describe('混剪结果的保存、作品库与重新生成', () => {
  it('保存到素材与作品（素材/作品 kind=VIDEO、作品标题“混剪作品”）；作品库可按来源工具筛选；重新生成扣费并成功', async () => {
    const user = await registerUser(app, { nickname: '混剪保存用户' });
    // 测试环境每个工作空间最多 3 个素材：这里用 2 个素材，保存结果后正好达到上限
    const imageA = await seedAsset(user, { kind: 'IMAGE', name: '门头.png' });
    const video = await seedAsset(user, { kind: 'VIDEO', name: '后厨片段.mp4' });
    const input = { assetIds: [imageA.id, video.id], aspectRatio: '9:16', durationSeconds: 4, transition: 'cut' };
    const job = (await submitTool(user, REMIX_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(152);
    await makeRemixWorker().tick();
    const detail = await getDetail(user, job.id);
    expect(detail.status).toBe('succeeded');
    const result = detail.results[0] as JobResultDto;
    expect(result.meta).toMatchObject({ assetCount: 2, imageCount: 1, videoCount: 1, aspectRatio: '9:16', durationSeconds: 4 });

    const saveAsset = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['ASSET'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    const asset = (await authed(app, user, 'get', `/api/v1/assets/${saveAsset.savedAssetId}`).expect(200)).body as AssetDto;
    expect(asset).toMatchObject({ kind: 'VIDEO', mimeType: 'video/mp4', width: 540, height: 960, durationMs: 4000, source: 'GENERATION' });
    expect(asset.name).toContain('混剪');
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
      title: '混剪作品',
      sourceToolKey: 'remix',
      sourceToolName: '混剪',
      isDemo: true,
      itemCount: 1,
    });
    expect(work.items[0]).toMatchObject({ kind: 'VIDEO', mimeType: 'video/mp4' });
    const filtered = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?kind=VIDEO&toolKey=remix`).expect(200))
      .body as WorkListResponse;
    expect(filtered.items.map((item) => item.id)).toEqual([workId]);

    const regenerated = (await submitTool(user, REMIX_TOOL_KEY, input, { retryOfJobId: job.id }).expect(201)).body as JobDto;
    expect(regenerated).toMatchObject({ retryOfJobId: job.id, status: 'queued', costCredits: 48 });
    expect(await balanceOf(user.workspaceId)).toBe(104);
    await makeRemixWorker().tick();
    expect((await getDetail(user, regenerated.id)).status).toBe('succeeded');
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
  });

  it('真实模式（PROVIDER_MODE=real）下混剪的预估与提交返回 503 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费', async () => {
    const user = await registerUser(app, { nickname: '混剪真实模式用户' });
    const imageA = await seedAsset(user);
    const imageB = await seedAsset(user);
    const input = { assetIds: [imageA.id, imageB.id], aspectRatio: '1:1', durationSeconds: 4, transition: 'cut' };
    const service = new JobService(
      prisma,
      config,
      queue,
      { leaseTimeoutMs: 5_000, maxAttempts: 3, internalToolsEnabled: true, maxAssetsPerWorkspace: 3, engineMode: 'real' },
      storage,
    );
    await expect(service.estimate(user.userId, user.workspaceId, { toolKey: REMIX_TOOL_KEY, input })).rejects.toMatchObject({
      code: 'PROVIDER_NOT_CONFIGURED',
      status: 503,
    });
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: REMIX_TOOL_KEY, input, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });
});
