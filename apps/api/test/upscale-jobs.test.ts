import {
  UPSCALE_TOOL_KEY,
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
import { createUpscaleToolHandlers, DbJobQueue, MockUpscaleProvider } from '@mfaa/integrations';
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

function makeUpscaleWorker(overrides: { handlers?: Map<string, JobHandler>; logs?: WorkerLog[] } = {}): JobWorker {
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
  const handlers = overrides.handlers ?? createUpscaleToolHandlers({ prisma, provider: new MockUpscaleProvider(storage) });
  return new JobWorker(queue, jobService, handlers, {
    leaseTimeoutMs: 15_000,
    heartbeatIntervalMs: 40,
    pollIntervalMs: 10,
    maxJobsPerTick: 20,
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

/** 直接写入一个用于高清修复的素材（图片 120×90 或音频），避免重复走 multipart 上传 */
async function seedAsset(user: TestUser, options: { kind?: 'IMAGE' | 'AUDIO'; name?: string; width?: number; height?: number } = {}): Promise<{ id: string; bytes: Buffer; width: number; height: number }> {
  const kind = options.kind ?? 'IMAGE';
  const width = options.width ?? 120;
  const height = options.height ?? 90;
  const id = crypto.randomUUID();
  const bytes =
    kind === 'IMAGE'
      ? await sharp({ create: { width, height, channels: 3, background: { r: 90, g: 110, b: 220 } } })
          .composite([
            {
              input: Buffer.from(
                `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect x="${Math.round(width * 0.15)}" y="${Math.round(height * 0.2)}" width="${Math.round(width * 0.3)}" height="${Math.round(height * 0.3)}" fill="#FDE68A"/><circle cx="${Math.round(width * 0.75)}" cy="${Math.round(height * 0.65)}" r="${Math.round(Math.min(width, height) * 0.2)}" fill="#22D3EE"/></svg>`,
              ),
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
      originalName: options.name ?? (kind === 'IMAGE' ? '待修复图片.png' : '音频.wav'),
      mimeType: kind === 'IMAGE' ? 'image/png' : 'audio/wav',
      sizeBytes: bytes.length,
      storageKey: key,
      thumbnailKey: null,
      width: kind === 'IMAGE' ? width : null,
      height: kind === 'IMAGE' ? height : null,
      source: 'UPLOAD',
    },
  });
  return { id, bytes, width, height };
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

describe('高清修复（Mock 全流程）与图片归属校验', () => {
  it('预估按倍数计价；图片不属于本空间、非图片素材、不存在或参数非法均被拒且不建任务、不扣费、不写授权记录', async () => {
    const user = await registerUser(app, { nickname: '高清修复用户' });
    const other = await registerUser(app, { nickname: '其他用户' });
    const reference = await seedAsset(user, { name: '海报.png' });
    const otherReference = await seedAsset(other);
    const audioAsset = await seedAsset(user, { kind: 'AUDIO' });
    const baseInput = { assetId: reference.id, factor: 2, sharpen: 0.5 };

    const estimate = (await estimateTool(user, UPSCALE_TOOL_KEY, baseInput).expect(200)).body as JobEstimateResponse;
    expect(estimate).toMatchObject({
      toolKey: UPSCALE_TOOL_KEY,
      toolName: '高清修复',
      costCredits: 10,
      availableCredits: 200,
      sufficient: true,
      isDemo: true,
    });
    expect(((await estimateTool(user, UPSCALE_TOOL_KEY, { ...baseInput, factor: 4 }).expect(200)).body as JobEstimateResponse).costCredits).toBe(20);
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);

    const rejectedInputs: unknown[] = [
      { ...baseInput, assetId: otherReference.id },
      { ...baseInput, assetId: crypto.randomUUID() },
      { ...baseInput, assetId: audioAsset.id },
      { ...baseInput, assetId: 'not-a-uuid' },
      { ...baseInput, factor: 3 },
      { ...baseInput, factor: 8 },
      { ...baseInput, factor: '2' },
      { ...baseInput, sharpen: -0.1 },
      { ...baseInput, sharpen: 1.1 },
      { ...baseInput, sharpen: '0.5' },
      { ...baseInput, extra: 'not-allowed' },
      {},
    ];
    for (const input of rejectedInputs) {
      const submit = await submitTool(user, UPSCALE_TOOL_KEY, input).expect(400);
      expect(submit.body.error.code).toBe('VALIDATION_ERROR');
      const est = await estimateTool(user, UPSCALE_TOOL_KEY, input).expect(400);
      expect(est.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
  });

  it('提交扣费并生成 2× 演示结果：PNG 尺寸翻倍、带演示水印与 EXIF/XMP 元数据、WebP 缩略图；列表不含 input', async () => {
    const user = await registerUser(app, { nickname: '高清修复全流程用户' });
    const reference = await seedAsset(user, { width: 120, height: 90 });
    const input = { assetId: reference.id, factor: 2, sharpen: 0.5 };
    const submitted = (await submitTool(user, UPSCALE_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(submitted).toMatchObject({
      toolKey: UPSCALE_TOOL_KEY,
      toolName: '高清修复',
      status: 'queued',
      isDemo: true,
      providerMode: 'MOCK',
      costCredits: 10,
      refunded: false,
      results: [],
    });
    expect(submitted.inputSummary).toEqual({ assetId: reference.id, factor: 2, sharpen: 0.5 });
    expect(await balanceOf(user.workspaceId)).toBe(190);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);

    const logs: WorkerLog[] = [];
    await makeUpscaleWorker({ logs }).tick();
    const detail = await getDetail(user, submitted.id);
    expect(detail).toMatchObject({ status: 'succeeded', progress: 100, refunded: false, attempts: 1, errorCode: null });
    expect(detail.input).toEqual(input);
    expect(detail.results).toHaveLength(1);
    const result = detail.results[0] as JobResultDto;
    expect(result).toMatchObject({
      resultType: 'IMAGE',
      mimeType: 'image/png',
      width: 240,
      height: 180,
      durationMs: null,
      isDemo: true,
      savedAssetId: null,
      savedWorkId: null,
    });
    expect(result.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.upscale',
      factor: 2,
      sharpen: 0.5,
      kernel: 'lanczos3',
      sourceWidth: 120,
      sourceHeight: 90,
      outputWidth: 240,
      outputHeight: 180,
      scale: 2,
      capped: false,
    });
    const content = await fetchBinary(result.urls.content).expect(200);
    expect(content.headers['content-type']).toContain('image/png');
    const png = content.body as Buffer;
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(240);
    expect(meta.height).toBe(180);
    expect(meta.exif?.toString('utf8')).toContain('Mock');
    expect(meta.xmp?.toString('utf8')).toContain('Mock');
    const download = await fetchBinary(result.urls.download).expect(200);
    expect(download.headers['content-disposition']).toContain('attachment');
    const thumb = await fetchBinary(result.urls.thumbnail as string).expect(200);
    expect(thumb.headers['content-type']).toContain('image/webp');

    const list = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?toolKey=upscale`).expect(200))
      .body as JobListResponse;
    const listItem = list.items.find((item) => item.id === submitted.id);
    expect(listItem?.results).toHaveLength(1);
    expect(listItem && 'input' in listItem).toBe(false);

    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: submitted.id } });
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({ status: 'succeeded', providerKey: 'mock.upscale', providerMode: 'MOCK', moderated: false });
    expect(logs.map((entry) => entry.event)).toEqual(expect.arrayContaining(['job.running', 'job.succeeded']));
    const outsider = await registerUser(app, { nickname: '外部用户' });
    await authed(app, outsider, 'get', `/api/v1/jobs/${submitted.id}`).expect(404);
  });

  it('任务执行前图片被删除：以 REFERENCE_IMAGE_NOT_FOUND 永久失败并退回额度', async () => {
    const user = await registerUser(app, { nickname: '高清修复失效图片用户' });
    const reference = await seedAsset(user);
    const input = { assetId: reference.id, factor: 2, sharpen: 0.5 };
    const job = (await submitTool(user, UPSCALE_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(190);

    await authed(app, user, 'delete', `/api/v1/assets/${reference.id}`).expect(200);
    await makeUpscaleWorker().tick();

    const detail = await getDetail(user, job.id);
    expect(detail).toMatchObject({ status: 'failed', errorCode: 'REFERENCE_IMAGE_NOT_FOUND', refunded: true, results: [] });
    expect(detail.errorMessage).toContain('图片');
    expect(await balanceOf(user.workspaceId)).toBe(200);
    const ledger = await prisma.creditLedger.findMany({ where: { workspaceId: user.workspaceId, jobId: job.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    expect(ledger.map((row) => [row.type, row.amount])).toEqual([
      ['CONSUME', -10],
      ['REFUND', 10],
    ]);
    expect(await prisma.generationResult.count({ where: { jobId: job.id } })).toBe(0);
  });
});

describe('高清修复结果的保存、作品库与重新生成', () => {
  it('4× 放大；保存到素材与作品（kind=IMAGE，作品标题为“高清修复作品”）；作品库可按来源工具筛选；重新生成重新扣费', async () => {
    const user = await registerUser(app, { nickname: '高清修复保存用户' });
    const reference = await seedAsset(user, { width: 160, height: 120 });
    const input = { assetId: reference.id, factor: 4, sharpen: 0 };
    const job = (await submitTool(user, UPSCALE_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(180);
    await makeUpscaleWorker().tick();
    const detail = await getDetail(user, job.id);
    expect(detail.status).toBe('succeeded');
    const result = detail.results[0] as JobResultDto;
    expect(result).toMatchObject({ resultType: 'IMAGE', mimeType: 'image/png', width: 640, height: 480 });
    expect(result.meta).toMatchObject({ factor: 4, sharpen: 0, outputWidth: 640, outputHeight: 480, capped: false });

    const saveAsset = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['ASSET'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    const asset = (await authed(app, user, 'get', `/api/v1/assets/${saveAsset.savedAssetId}`).expect(200)).body as AssetDto;
    expect(asset).toMatchObject({ kind: 'IMAGE', mimeType: 'image/png', width: 640, height: 480, source: 'GENERATION' });
    expect(asset.name).toContain('高清修复');
    expect(asset.urls.thumbnail).toContain('/api/v1/files/');

    const saveWork = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['WORK'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    const workId = saveWork.savedWorkId as string;
    expect(workId).toBeTruthy();
    const work = (await authed(app, user, 'get', `/api/v1/works/${workId}`).expect(200)).body as WorkDetailDto;
    expect(work).toMatchObject({
      kind: 'IMAGE',
      title: '高清修复作品',
      sourceToolKey: 'upscale',
      sourceToolName: '高清修复',
      isDemo: true,
      itemCount: 1,
    });
    expect(work.items[0]).toMatchObject({ kind: 'IMAGE', mimeType: 'image/png' });
    const filtered = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?kind=IMAGE&toolKey=upscale`).expect(200))
      .body as WorkListResponse;
    expect(filtered.items.map((item) => item.id)).toEqual([workId]);

    const regenerated = (
      await submitTool(user, UPSCALE_TOOL_KEY, input, { retryOfJobId: job.id }).expect(201)
    ).body as JobDto;
    expect(regenerated).toMatchObject({ retryOfJobId: job.id, status: 'queued', costCredits: 20 });
    expect(await balanceOf(user.workspaceId)).toBe(160);
    await makeUpscaleWorker().tick();
    expect((await getDetail(user, regenerated.id)).status).toBe('succeeded');
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
  });

  it('真实模式（PROVIDER_MODE=real）下高清修复的预估与提交返回 503 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费', async () => {
    const user = await registerUser(app, { nickname: '高清修复真实模式用户' });
    const reference = await seedAsset(user);
    const input = { assetId: reference.id, factor: 2, sharpen: 0.5 };
    const service = new JobService(
      prisma,
      config,
      queue,
      { leaseTimeoutMs: 5_000, maxAttempts: 3, internalToolsEnabled: true, maxAssetsPerWorkspace: 3, engineMode: 'real' },
      storage,
    );
    await expect(
      service.estimate(user.userId, user.workspaceId, { toolKey: UPSCALE_TOOL_KEY, input }),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: UPSCALE_TOOL_KEY, input, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });
});
