import {
  IMAGE_TO_IMAGE_TOOL_KEY,
  TEXT_TO_IMAGE_TOOL_KEY,
  JobPermanentError,
  JobService,
  JobWorker,
  type JobExecutionResult,
  type JobHandler,
  type StorageProvider,
} from '@mfaa/core';
import type { AssetDto, JobDetailDto, JobDto, JobEstimateResponse, JobListResponse, JobResultDto } from '@mfaa/contracts';
import { createImageToolHandlers, DbJobQueue, MockImageProvider } from '@mfaa/integrations';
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

const SECRET_PROMPT = '绝密提示词-春季新品海报-不应出现在日志-7c2f';
const T2I_INPUT = { prompt: SECRET_PROMPT, aspectRatio: '1:1', style: 'poster', count: 2 };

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

function makeImageWorker(
  overrides: {
    handlers?: Map<string, JobHandler>;
    logs?: WorkerLog[];
    leaseTimeoutMs?: number;
    heartbeatIntervalMs?: number;
    maxJobsPerTick?: number;
  } = {},
): JobWorker {
  const jobService = new JobService(
    prisma,
    config,
    queue,
    {
      leaseTimeoutMs: 5_000,
      maxAttempts: 3,
      internalToolsEnabled: true,
      maxAssetsPerWorkspace: config.maxAssetsPerWorkspace,
      resultUrlTtlSeconds: config.signedUrlTtlSeconds,
    },
    storage,
  );
  const handlers =
    overrides.handlers ??
    createImageToolHandlers({ prisma, storage, provider: new MockImageProvider(storage) });
  return new JobWorker(queue, jobService, handlers, {
    leaseTimeoutMs: overrides.leaseTimeoutMs ?? 5_000,
    heartbeatIntervalMs: overrides.heartbeatIntervalMs ?? 40,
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

async function jobLedger(workspaceId: string, jobId: string) {
  return prisma.creditLedger.findMany({
    where: { workspaceId, jobId, type: { in: ['CONSUME', 'REFUND'] } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

async function getDetail(user: TestUser, jobId: string): Promise<JobDetailDto> {
  return (await authed(app, user, 'get', `/api/v1/jobs/${jobId}`).expect(200)).body as JobDetailDto;
}

/** 直接写入一个用于图生图参考图的素材（PNG 或 WAV），避免重复走 multipart 上传 */
async function seedAsset(
  user: TestUser,
  options: { kind?: 'IMAGE' | 'AUDIO'; name?: string } = {},
): Promise<{ id: string; bytes: Buffer }> {
  const kind = options.kind ?? 'IMAGE';
  const id = crypto.randomUUID();
  const bytes =
    kind === 'IMAGE'
      ? await sharp({ create: { width: 96, height: 64, channels: 3, background: { r: 90, g: 110, b: 220 } } })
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
      width: kind === 'IMAGE' ? 96 : null,
      height: kind === 'IMAGE' ? 64 : null,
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

describe('文生图（Mock 全流程）', () => {
  it('预估按张计价；提交扣费与流水一致；Worker 生成带水印与元数据的演示图；详情含输入、列表不含输入', async () => {
    const user = await registerUser(app, { nickname: '文生图用户' });

    const estimate = (await estimateTool(user, TEXT_TO_IMAGE_TOOL_KEY, T2I_INPUT).expect(200)).body as JobEstimateResponse;
    expect(estimate).toMatchObject({
      toolKey: TEXT_TO_IMAGE_TOOL_KEY,
      toolName: '文生图',
      costCredits: 20,
      availableCredits: 200,
      sufficient: true,
      isDemo: true,
    });
    // 预估不扣费、不建任务
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);

    const submitted = (await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, T2I_INPUT).expect(201)).body as JobDto;
    expect(submitted).toMatchObject({
      toolKey: TEXT_TO_IMAGE_TOOL_KEY,
      toolName: '文生图',
      status: 'queued',
      isDemo: true,
      providerMode: 'MOCK',
      costCredits: 20,
      refunded: false,
      results: [],
    });
    expect(JSON.stringify(submitted)).not.toContain(SECRET_PROMPT);
    expect(await balanceOf(user.workspaceId)).toBe(180);
    const consumed = await jobLedger(user.workspaceId, submitted.id);
    expect(consumed.map((row) => [row.type, row.amount, row.balanceAfter])).toEqual([['CONSUME', -20, 180]]);

    const logs: WorkerLog[] = [];
    const worker = makeImageWorker({ logs });
    const tick = await worker.tick();
    expect(tick.processed).toBeGreaterThanOrEqual(1);

    const detail = await getDetail(user, submitted.id);
    expect(detail).toMatchObject({ status: 'succeeded', progress: 100, refunded: false, attempts: 1, errorCode: null });
    expect(detail.input).toEqual(T2I_INPUT);
    expect(detail.results).toHaveLength(2);

    for (const [index, result] of detail.results.entries()) {
      expect(result).toMatchObject({
        sortIndex: index,
        resultType: 'IMAGE',
        mimeType: 'image/png',
        width: 1024,
        height: 1024,
        isDemo: true,
        savedAssetId: null,
        savedWorkId: null,
      });
      expect(result.meta).toMatchObject({ mock: true, watermark: true, style: 'poster', aspectRatio: '1:1' });
      expect(result.urls.content).toContain('/api/v1/files/');
      expect(result.urls.thumbnail).toContain('/api/v1/files/');
      expect(result.urls.download).toContain('/api/v1/files/');

      const content = await fetchBinary(result.urls.content).expect(200);
      expect(content.headers['content-type']).toContain('image/png');
      expect(Buffer.isBuffer(content.body)).toBe(true);
      expect(content.body.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      const meta = await sharp(content.body as Buffer).metadata();
      expect(meta.width).toBe(1024);
      expect(meta.exif?.toString('utf8')).toContain('Mock');
      expect(meta.xmp?.toString('utf8')).toContain('Mock');

      const download = await fetchBinary(result.urls.download).expect(200);
      expect(download.headers['content-disposition']).toContain('attachment');
      expect(download.headers['content-disposition']).toContain('filename');

      const thumb = await fetchBinary(result.urls.thumbnail as string).expect(200);
      expect(thumb.headers['content-type']).toContain('image/webp');
    }

    // 列表返回结果但不返回原始输入
    const list = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs`).expect(200))
      .body as JobListResponse;
    const listItem = list.items.find((item) => item.id === submitted.id);
    expect(listItem?.results).toHaveLength(2);
    expect(listItem && 'input' in listItem).toBe(false);
    expect(JSON.stringify(list)).not.toContain(SECRET_PROMPT);

    // 调用日志、事件、审计与结果元数据均不含提示词原文
    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: submitted.id } });
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({ status: 'succeeded', providerKey: 'mock.image', providerMode: 'MOCK', moderated: false });
    expect(invocations[0]?.paramsSummary).toContain('promptLength');
    expect(invocations[0]?.paramsSummary).not.toContain(SECRET_PROMPT);
    const events = await prisma.jobEvent.findMany({ where: { jobId: submitted.id } });
    expect(events.some((event) => event.status === 'succeeded' && event.progress === 100)).toBe(true);
    expect(events.some((event) => event.status === 'running' && (event.progress ?? 0) > 0)).toBe(true);
    const audits = await prisma.auditLog.findMany({ where: { resourceType: 'job', resourceId: submitted.id } });
    expect(audits.map((row) => row.action)).toEqual(expect.arrayContaining(['job.submit', 'job.succeeded']));
    const storedResults = await prisma.generationResult.findMany({ where: { jobId: submitted.id } });
    expect(storedResults).toHaveLength(2);
    for (const text of [
      JSON.stringify(events),
      JSON.stringify(audits),
      JSON.stringify(storedResults.map((row) => row.metaJson)),
      JSON.stringify(logs),
    ]) {
      expect(text).not.toContain(SECRET_PROMPT);
    }
    expect(logs.map((entry) => entry.event)).toEqual(expect.arrayContaining(['job.running', 'job.succeeded']));
  });

  it('参数非法被拒且不扣费：空提示词、非法比例/风格、超数量、未知字段', async () => {
    const user = await registerUser(app, { nickname: '参数校验用户' });
    const invalidInputs: unknown[] = [
      { ...T2I_INPUT, prompt: '   ' },
      { ...T2I_INPUT, aspectRatio: '2:1' },
      { ...T2I_INPUT, style: 'unknown' },
      { ...T2I_INPUT, count: 5 },
      { ...T2I_INPUT, count: 0 },
      { ...T2I_INPUT, prompt: 'x'.repeat(501) },
      { ...T2I_INPUT, extra: 'not-allowed' },
      {},
    ];
    for (const input of invalidInputs) {
      const response = await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, input).expect(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      const estimate = await estimateTool(user, TEXT_TO_IMAGE_TOOL_KEY, input).expect(400);
      expect(estimate.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
  });
});

describe('图生图（Mock 全流程）与参考图归属校验', () => {
  it('参考图属于当前工作空间时可提交并生成合成结果；不属于本空间、非图片或不存在均被拒且不扣费', async () => {
    const user = await registerUser(app, { nickname: '图生图用户' });
    const other = await registerUser(app, { nickname: '其他用户' });
    const reference = await seedAsset(user, { name: '门店参考图.png' });
    const otherReference = await seedAsset(other);
    const audioAsset = await seedAsset(user, { kind: 'AUDIO' });
    const baseInput = { assetId: reference.id, prompt: '换成国潮红金风格，突出节日氛围', strength: 0.7, style: 'guochao' };

    const estimate = (await estimateTool(user, IMAGE_TO_IMAGE_TOOL_KEY, baseInput).expect(200)).body as JobEstimateResponse;
    expect(estimate).toMatchObject({ toolKey: IMAGE_TO_IMAGE_TOOL_KEY, toolName: '图生图', costCredits: 15, isDemo: true, sufficient: true });

    // 被拒的输入
    const rejectedInputs: unknown[] = [
      { ...baseInput, assetId: otherReference.id },
      { ...baseInput, assetId: crypto.randomUUID() },
      { ...baseInput, assetId: audioAsset.id },
      { ...baseInput, assetId: 'not-a-uuid' },
      { ...baseInput, strength: 0 },
      { ...baseInput, strength: 1.5 },
      { ...baseInput, prompt: '' },
      { ...baseInput, style: 'nope' },
    ];
    for (const input of rejectedInputs) {
      const submit = await submitTool(user, IMAGE_TO_IMAGE_TOOL_KEY, input).expect(400);
      expect(submit.body.error.code).toBe('VALIDATION_ERROR');
      const est = await estimateTool(user, IMAGE_TO_IMAGE_TOOL_KEY, input).expect(400);
      expect(est.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);

    // 正常提交并执行
    const submitted = (await submitTool(user, IMAGE_TO_IMAGE_TOOL_KEY, baseInput).expect(201)).body as JobDto;
    expect(submitted).toMatchObject({ toolKey: IMAGE_TO_IMAGE_TOOL_KEY, costCredits: 15, isDemo: true, status: 'queued' });
    expect(await balanceOf(user.workspaceId)).toBe(185);

    const worker = makeImageWorker();
    await worker.tick();
    const detail = await getDetail(user, submitted.id);
    expect(detail.status).toBe('succeeded');
    expect(detail.input).toEqual(baseInput);
    expect(detail.results).toHaveLength(1);
    const result = detail.results[0] as JobResultDto;
    expect(result).toMatchObject({ width: 1024, height: 1024, mimeType: 'image/png', isDemo: true });
    expect(result.meta).toMatchObject({ mock: true, watermark: true, source: 'REFERENCE_IMAGE', strength: 0.7, style: 'guochao' });
    const content = await fetchBinary(result.urls.content).expect(200);
    expect(content.body.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect((await jobLedger(user.workspaceId, submitted.id)).map((row) => [row.type, row.amount])).toEqual([['CONSUME', -15]]);
  });
});

describe('结果保存到素材与作品（幂等、配额、权限）', () => {
  it('保存到素材：独立存储键、用量增加、重复保存幂等；保存到作品：同一任务归入同一作品并关联素材；删除后可恢复', async () => {
    const user = await registerUser(app, { nickname: '保存用户' });
    const job = (await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, T2I_INPUT).expect(201)).body as JobDto;
    await makeImageWorker().tick();
    const detail = await getDetail(user, job.id);
    const [first, second] = detail.results;
    expect(first && second).toBeTruthy();
    const usageBefore = (
      await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200)
    ).body as { assetCount: number; workCount: number; storageUsedBytes: number };
    expect(usageBefore.assetCount).toBe(0);

    // 1) 保存到素材
    const saveFirst = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${first!.id}/save`).send({ targets: ['ASSET'] }).expect(200)
    ).body as { resultId: string; savedAssetId: string | null; savedWorkId: string | null };
    expect(saveFirst.savedAssetId).toBeTruthy();
    expect(saveFirst.savedWorkId).toBeNull();

    const asset = (await authed(app, user, 'get', `/api/v1/assets/${saveFirst.savedAssetId}`).expect(200)).body as AssetDto;
    expect(asset).toMatchObject({
      kind: 'IMAGE',
      mimeType: 'image/png',
      width: 1024,
      height: 1024,
      source: 'GENERATION',
      category: 'GENERAL',
    });
    expect(asset.name).toContain('文生图');
    const assetContent = await fetchBinary(asset.urls.content).expect(200);
    expect(assetContent.headers['content-type']).toContain('image/png');
    const assetThumb = await fetchBinary(asset.urls.thumbnail as string).expect(200);
    expect(assetThumb.headers['content-type']).toContain('image/webp');
    // 保存不改变额度与流水
    expect(await balanceOf(user.workspaceId)).toBe(180);
    expect((await jobLedger(user.workspaceId, job.id)).map((row) => row.type)).toEqual(['CONSUME']);

    const usageAfterAsset = (
      await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200)
    ).body as { assetCount: number; workCount: number; storageUsedBytes: number };
    expect(usageAfterAsset.assetCount).toBe(1);
    expect(usageAfterAsset.storageUsedBytes).toBeGreaterThan(0);
    expect(usageAfterAsset.workCount).toBe(0);

    // 幂等：重复保存返回同一素材，不新增文件/用量
    const saveAgain = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${first!.id}/save`).send({ targets: ['ASSET'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    expect(saveAgain.savedAssetId).toBe(saveFirst.savedAssetId);
    const usageAfterRepeat = (
      await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200)
    ).body as { assetCount: number; storageUsedBytes: number };
    expect(usageAfterRepeat.assetCount).toBe(1);
    expect(usageAfterRepeat.storageUsedBytes).toBe(usageAfterAsset.storageUsedBytes);

    // 2) 保存到作品（自动确保素材存在）
    const saveWork = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${first!.id}/save`).send({ targets: ['WORK'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    expect(saveWork.savedWorkId).toBeTruthy();
    expect(saveWork.savedAssetId).toBe(saveFirst.savedAssetId);
    const workId = saveWork.savedWorkId as string;
    const work = await prisma.work.findUnique({ where: { id: workId }, include: { items: true } });
    expect(work).toMatchObject({
      workspaceId: user.workspaceId,
      createdById: user.userId,
      kind: 'IMAGE',
      sourceJobId: job.id,
      visibility: 'PRIVATE',
      coverAssetId: saveFirst.savedAssetId,
    });
    expect(work?.title).toContain('文生图');
    expect(work?.items.map((item) => item.assetId)).toEqual([saveFirst.savedAssetId]);

    // 同一任务的第二个结果保存到作品：归入同一作品
    const saveSecondWork = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${second!.id}/save`).send({ targets: ['WORK'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    expect(saveSecondWork.savedWorkId).toBe(workId);
    expect(saveSecondWork.savedAssetId).toBeTruthy();
    expect(saveSecondWork.savedAssetId).not.toBe(saveFirst.savedAssetId);
    const workAfter = await prisma.work.findUnique({ where: { id: workId }, include: { items: true } });
    expect(workAfter?.items).toHaveLength(2);
    expect(workAfter?.coverAssetId).toBe(saveFirst.savedAssetId);

    // 详情反映保存状态
    const detailAfter = await getDetail(user, job.id);
    expect(detailAfter.results.find((item) => item.id === first!.id)).toMatchObject({
      savedAssetId: saveFirst.savedAssetId,
      savedWorkId: workId,
    });
    expect(detailAfter.results.find((item) => item.id === second!.id)).toMatchObject({
      savedAssetId: saveSecondWork.savedAssetId,
      savedWorkId: workId,
    });

    // 3) 删除素材后重新保存：恢复同一素材记录（不新增计数）并可再次访问文件
    await authed(app, user, 'delete', `/api/v1/assets/${saveFirst.savedAssetId}`).expect(200);
    await authed(app, user, 'get', `/api/v1/assets/${saveFirst.savedAssetId}`).expect(404);
    const restored = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${first!.id}/save`).send({ targets: ['ASSET'] }).expect(200)
    ).body as { savedAssetId: string | null };
    expect(restored.savedAssetId).toBe(saveFirst.savedAssetId);
    const restoredAsset = (await authed(app, user, 'get', `/api/v1/assets/${restored.savedAssetId}`).expect(200)).body as AssetDto;
    expect(restoredAsset.source).toBe('GENERATION');
    await fetchBinary(restoredAsset.urls.content).expect(200);

    // 4) 权限隔离与非法目标
    const outsider = await registerUser(app, { nickname: '外部用户' });
    await authed(app, outsider, 'post', `/api/v1/jobs/${job.id}/results/${first!.id}/save`).send({ targets: ['ASSET'] }).expect(404);
    await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${first!.id}/save`).send({ targets: [] }).expect(400);
    await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${first!.id}/save`).send({ targets: ['UNKNOWN'] }).expect(400);
    await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${crypto.randomUUID()}/save`)
      .send({ targets: ['ASSET'] })
      .expect(404);
  });

  it('保存到素材受素材数量上限约束（超限返回 ASSET_LIMIT_EXCEEDED 且不新增素材）', async () => {
    const user = await registerUser(app, { nickname: '配额用户' });
    // 测试环境 MAX_ASSETS_PER_WORKSPACE=3：先占满 3 个素材
    for (let index = 0; index < 3; index += 1) {
      await seedAsset(user, { name: `占位素材-${index}.png` });
    }
    const job = (await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, { ...T2I_INPUT, count: 1 }).expect(201)).body as JobDto;
    await makeImageWorker().tick();
    const detail = await getDetail(user, job.id);
    const result = detail.results[0] as JobResultDto;
    expect(result).toBeTruthy();

    const response = await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`)
      .send({ targets: ['ASSET'] })
      .expect(400);
    expect(response.body.error.code).toBe('ASSET_LIMIT_EXCEEDED');
    expect(await prisma.asset.count({ where: { workspaceId: user.workspaceId, deletedAt: null } })).toBe(3);
    const stillUnsaved = await getDetail(user, job.id);
    expect(stillUnsaved.results[0]?.savedAssetId).toBeNull();
  });
});

describe('失败退款、重试与重新生成', () => {
  it('处理器永久失败 → 自动退款；重试创建新任务并重新扣费；重新生成指向已成功任务；原任务保持终态', async () => {
    const user = await registerUser(app, { nickname: '重试用户' });
    const input = { ...T2I_INPUT, count: 1 };
    const job = (await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, input).expect(201)).body as JobDto;

    const failingHandler: JobHandler = {
      toolKey: TEXT_TO_IMAGE_TOOL_KEY,
      execute: async (): Promise<JobExecutionResult> => {
        throw new JobPermanentError('MOCK_PROVIDER_FAILURE', '模拟的图片生成失败（测试）');
      },
    };
    const failingWorker = makeImageWorker({ handlers: new Map([[TEXT_TO_IMAGE_TOOL_KEY, failingHandler]]) });
    await failingWorker.tick();

    const failed = await getDetail(user, job.id);
    expect(failed).toMatchObject({
      status: 'failed',
      refunded: true,
      attempts: 1,
      errorCode: 'MOCK_PROVIDER_FAILURE',
      results: [],
    });
    expect(failed.errorMessage).toContain('模拟的图片生成失败');
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect((await jobLedger(user.workspaceId, job.id)).map((row) => [row.type, row.amount])).toEqual([
      ['CONSUME', -10],
      ['REFUND', 10],
    ]);

    // 重试：新任务（retryOfJobId 指向旧任务），重新扣费
    const retryClientId = crypto.randomUUID();
    const retried = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/retry`).send({ clientRequestId: retryClientId }).expect(201)
    ).body as JobDto;
    expect(retried.id).not.toBe(job.id);
    expect(retried).toMatchObject({ status: 'queued', retryOfJobId: job.id, costCredits: 10, refunded: false, results: [] });
    expect(await balanceOf(user.workspaceId)).toBe(190);
    expect((await jobLedger(user.workspaceId, retried.id)).map((row) => [row.type, row.amount])).toEqual([['CONSUME', -10]]);

    // 用真实 Mock 处理器执行重试后的任务
    await makeImageWorker().tick();
    const success = await getDetail(user, retried.id);
    expect(success.status).toBe('succeeded');
    expect(success.results).toHaveLength(1);
    expect(success.results[0]).toMatchObject({ isDemo: true, mimeType: 'image/png' });
    expect(await balanceOf(user.workspaceId)).toBe(190);
    // 原任务保持失败终态，不被重试影响
    expect((await getDetail(user, job.id)).status).toBe('failed');

    // 重新生成：以已成功任务为 retryOfJobId 提交新任务（新 clientRequestId），再次扣费
    const regenerated = (
      await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, input, { retryOfJobId: retried.id }).expect(201)
    ).body as JobDto;
    expect(regenerated).toMatchObject({ retryOfJobId: retried.id, status: 'queued', costCredits: 10 });
    expect(await balanceOf(user.workspaceId)).toBe(180);

    // retryOfJobId 指向未结束的任务 → 409；指向其他用户/工作空间的任务 → 404
    const pending = (await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, input).expect(201)).body as JobDto;
    const notFinished = await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, input, { retryOfJobId: pending.id }).expect(409);
    expect(notFinished.body.error.code).toBe('JOB_NOT_RETRYABLE');
    const outsider = await registerUser(app, { nickname: '外部用户' });
    await submitTool(outsider, TEXT_TO_IMAGE_TOOL_KEY, input, { retryOfJobId: retried.id }).expect(404);

    // 收尾：处理掉剩余排队任务（regenerated + pending 两个，按创建顺序）
    await makeImageWorker().tick();
    expect((await getDetail(user, regenerated.id)).status).toBe('succeeded');
    expect((await getDetail(user, pending.id)).status).toBe('succeeded');
    // 200 - 10（重试）- 10（重新生成）- 10（pending）= 170
    expect(await balanceOf(user.workspaceId)).toBe(170);
  });
});

describe('额度不足、真实模式与取消清理', () => {
  it('额度不足时返回 402 且不创建任务、不扣费；预估提示余额不足', async () => {
    const user = await registerUser(app, { nickname: '余额不足用户' });
    await prisma.creditAccount.update({ where: { workspaceId: user.workspaceId }, data: { available: 5 } });
    const estimate = (await estimateTool(user, TEXT_TO_IMAGE_TOOL_KEY, T2I_INPUT).expect(200)).body as JobEstimateResponse;
    expect(estimate).toMatchObject({ costCredits: 20, availableCredits: 5, sufficient: false });
    const submit = await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, T2I_INPUT).expect(402);
    expect(submit.body.error.code).toBe('INSUFFICIENT_CREDITS');
    expect(await balanceOf(user.workspaceId)).toBe(5);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await prisma.creditLedger.count({ where: { workspaceId: user.workspaceId, type: 'CONSUME' } })).toBe(0);
  });

  it('真实模式（PROVIDER_MODE=real）下提交与预估返回 503 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费', async () => {
    const user = await registerUser(app, { nickname: '真实模式用户' });
    const service = new JobService(
      prisma,
      config,
      queue,
      { leaseTimeoutMs: 5_000, maxAttempts: 3, internalToolsEnabled: true, maxAssetsPerWorkspace: 3, engineMode: 'real' },
      storage,
    );
    await expect(
      service.estimate(user.userId, user.workspaceId, { toolKey: TEXT_TO_IMAGE_TOOL_KEY, input: T2I_INPUT }),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: TEXT_TO_IMAGE_TOOL_KEY, input: T2I_INPUT, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });

  it('取消运行中的图片任务：退款一次，迟到的结果文件与结果记录被丢弃清理', async () => {
    const user = await registerUser(app, { nickname: '取消清理用户' });
    const job = (await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, { ...T2I_INPUT, count: 1 }).expect(201)).body as JobDto;

    let releaseGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    let markStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const artifactKey = `workspaces/${user.workspaceId}/results/${job.id}/1/result.png`;
    const gatedHandler: JobHandler = {
      toolKey: TEXT_TO_IMAGE_TOOL_KEY,
      execute: async (): Promise<JobExecutionResult> => {
        await storage.putBuffer(artifactKey, Buffer.from('late-artifact'), 'image/png');
        markStarted();
        await gate;
        return {
          meta: { mock: true },
          results: [{ resultType: 'IMAGE', storageKey: artifactKey, mimeType: 'image/png', width: 16, height: 16, isDemo: true }],
        };
      },
    };
    const logs: WorkerLog[] = [];
    const worker = makeImageWorker({
      handlers: new Map([[TEXT_TO_IMAGE_TOOL_KEY, gatedHandler]]),
      logs,
      heartbeatIntervalMs: 25,
      maxJobsPerTick: 1,
    });

    const tickPromise = worker.tick();
    await started;
    const cancelled = (await authed(app, user, 'post', `/api/v1/jobs/${job.id}/cancel`).expect(200)).body as JobDto;
    expect(cancelled).toMatchObject({ status: 'cancelled', refunded: true });
    expect(await balanceOf(user.workspaceId)).toBe(200);
    // 等心跳感知到任务已取消
    await new Promise((resolve) => setTimeout(resolve, 80));
    releaseGate();
    await tickPromise;

    const finalJob = await getDetail(user, job.id);
    expect(finalJob).toMatchObject({ status: 'cancelled', refunded: true, results: [] });
    expect(await prisma.generationResult.count({ where: { jobId: job.id } })).toBe(0);
    await expect(storage.getBuffer(artifactKey)).rejects.toThrow();
    expect((await jobLedger(user.workspaceId, job.id)).map((row) => row.type)).toEqual(['CONSUME', 'REFUND']);
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(logs.map((entry) => entry.event)).toContain('job.discarded');
    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: job.id } });
    expect(invocations.map((row) => row.status)).toEqual(['cancelled']);
  });
});
