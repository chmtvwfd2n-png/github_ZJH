import {
  VIDEO_TO_PROMPT_TOOL_KEY,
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
import { createVideoPromptToolHandlers, DbJobQueue, MockVideoPromptProvider } from '@mfaa/integrations';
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

const VIDEO_INPUT = { purpose: 'text-to-video', focus: 'shot' };

const binaryParser = (res: NodeJS.ReadableStream & { on: (event: string, cb: (chunk: Buffer) => void) => void }, callback: (err: Error | null, body: Buffer) => void): void => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

function fetchBinary(url: string): request.Test {
  return request(app.getHttpServer()).get(url).buffer(true).parse(binaryParser as never);
}

function makePromptWorker(overrides: { handlers?: Map<string, JobHandler> } = {}): JobWorker {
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
  const handlers = overrides.handlers ?? createVideoPromptToolHandlers({ prisma, provider: new MockVideoPromptProvider(storage) });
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

/** 直接写入一个用于视频反推提示词的素材（视频或图片），避免重复走 multipart 上传 */
async function seedAsset(user: TestUser, options: { kind?: 'VIDEO' | 'IMAGE'; name?: string; sizeBytes?: number } = {}): Promise<{ id: string }> {
  const kind = options.kind ?? 'VIDEO';
  const id = crypto.randomUUID();
  const bytes =
    kind === 'VIDEO'
      ? Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(256)])
      : await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 90, g: 110, b: 220 } } }).png().toBuffer();
  const ext = kind === 'VIDEO' ? 'mp4' : 'png';
  const mimeType = kind === 'VIDEO' ? 'video/mp4' : 'image/png';
  const key = `workspaces/${user.workspaceId}/assets/test/${id}/original.${ext}`;
  await storage.putBuffer(key, bytes, mimeType);
  await prisma.asset.create({
    data: {
      id,
      workspaceId: user.workspaceId,
      uploaderId: user.userId,
      kind,
      originalName: options.name ?? (kind === 'VIDEO' ? '门店探店.mp4' : '封面.png'),
      mimeType,
      sizeBytes: options.sizeBytes ?? bytes.length,
      storageKey: key,
      thumbnailKey: null,
      width: kind === 'IMAGE' ? 64 : null,
      height: kind === 'IMAGE' ? 64 : null,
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

describe('视频反推提示词（Mock 全流程）与视频归属校验', () => {
  it('预估固定 15 点；视频不属于本空间、非视频素材、不存在或参数非法均被拒且不建任务、不扣费、不写授权记录', async () => {
    const user = await registerUser(app, { nickname: '反推提示词用户' });
    const other = await registerUser(app, { nickname: '其他用户' });
    const video = await seedAsset(user, { name: '门店探店.mp4' });
    const otherVideo = await seedAsset(other);
    const imageAsset = await seedAsset(user, { kind: 'IMAGE' });
    const baseInput = { assetId: video.id, ...VIDEO_INPUT };

    const estimate = (await estimateTool(user, VIDEO_TO_PROMPT_TOOL_KEY, baseInput).expect(200)).body as JobEstimateResponse;
    expect(estimate).toMatchObject({
      toolKey: VIDEO_TO_PROMPT_TOOL_KEY,
      toolName: '视频反推提示词',
      costCredits: 15,
      availableCredits: 200,
      sufficient: true,
      isDemo: true,
    });
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);

    const rejectedInputs: unknown[] = [
      { ...baseInput, assetId: otherVideo.id },
      { ...baseInput, assetId: crypto.randomUUID() },
      { ...baseInput, assetId: imageAsset.id },
      { ...baseInput, assetId: 'not-a-uuid' },
      { ...baseInput, purpose: 'unknown' },
      { ...baseInput, focus: 'unknown' },
      { ...baseInput, focus: undefined },
      { ...baseInput, extra: 'not-allowed' },
      {},
    ];
    for (const input of rejectedInputs) {
      const submit = await submitTool(user, VIDEO_TO_PROMPT_TOOL_KEY, input).expect(400);
      expect(submit.body.error.code).toBe('VALIDATION_ERROR');
      const est = await estimateTool(user, VIDEO_TO_PROMPT_TOOL_KEY, input).expect(400);
      expect(est.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
  });

  it('提交扣费并生成结构化提示词模板（textContent）与结果卡片 PNG；列表不含 input；非成员不可查看任务', async () => {
    const user = await registerUser(app, { nickname: '反推提示词全流程用户' });
    const video = await seedAsset(user, { name: '门店探店.mp4', sizeBytes: 2_516_582 });
    const input = { assetId: video.id, ...VIDEO_INPUT };
    const submitted = (await submitTool(user, VIDEO_TO_PROMPT_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(submitted).toMatchObject({
      toolKey: VIDEO_TO_PROMPT_TOOL_KEY,
      toolName: '视频反推提示词',
      status: 'queued',
      isDemo: true,
      providerMode: 'MOCK',
      costCredits: 15,
      refunded: false,
      results: [],
    });
    expect(submitted.inputSummary).toEqual({ assetId: video.id, purpose: 'text-to-video', focus: 'shot' });
    expect(await balanceOf(user.workspaceId)).toBe(185);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);

    await makePromptWorker().tick();
    const detail = await getDetail(user, submitted.id);
    expect(detail).toMatchObject({ status: 'succeeded', progress: 100, refunded: false, attempts: 1, errorCode: null });
    expect(detail.input).toEqual(input);
    expect(detail.results).toHaveLength(1);
    const result = detail.results[0] as JobResultDto;
    expect(result).toMatchObject({
      resultType: 'TEXT',
      mimeType: 'image/png',
      width: 1080,
      height: 1440,
      durationMs: null,
      isDemo: true,
      savedAssetId: null,
      savedWorkId: null,
    });
    const text = result.textContent ?? '';
    expect(text).toContain('【模拟反推｜非真实视频理解，不解析视频画面内容】');
    expect(text).toContain('来源视频：门店探店.mp4（video/mp4，2.4 MB，时长未解析，按约');
    expect(text).toContain('复用目标：文生视频 · 分析重点：镜头与画面');
    expect(text).toContain('结构拆解：');
    expect(text).toContain('未分析视频画面、音频或字幕，不代表真实视频理解结果');
    expect(result.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.video-prompt',
      purpose: 'text-to-video',
      focus: 'shot',
      estimatedDuration: true,
      sourceMimeType: 'video/mp4',
      sourceSizeBytes: 2_516_582,
    });

    const content = await fetchBinary(result.urls.content).expect(200);
    expect(content.headers['content-type']).toContain('image/png');
    const png = content.body as Buffer;
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1440);
    expect(meta.exif?.toString('utf8')).toContain('Mock');
    expect(meta.xmp?.toString('utf8')).toContain('Mock');
    const download = await fetchBinary(result.urls.download).expect(200);
    expect(download.headers['content-disposition']).toContain('attachment');
    const thumb = await fetchBinary(result.urls.thumbnail as string).expect(200);
    expect(thumb.headers['content-type']).toContain('image/webp');

    const list = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?toolKey=video-to-prompt`).expect(200))
      .body as JobListResponse;
    const listItem = list.items.find((item) => item.id === submitted.id);
    expect(listItem?.results).toHaveLength(1);
    expect(listItem?.results[0]?.textContent).toBe(text);
    expect(listItem && 'input' in listItem).toBe(false);

    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: submitted.id } });
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({ status: 'succeeded', providerKey: 'mock.video-prompt', providerMode: 'MOCK', moderated: false });

    const outsider = await registerUser(app, { nickname: '外部用户' });
    await authed(app, outsider, 'get', `/api/v1/jobs/${submitted.id}`).expect(404);
  });

  it('任务执行前视频被删除：以 REFERENCE_VIDEO_NOT_FOUND 永久失败并退回额度', async () => {
    const user = await registerUser(app, { nickname: '反推提示词失效视频用户' });
    const video = await seedAsset(user);
    const input = { assetId: video.id, ...VIDEO_INPUT };
    const job = (await submitTool(user, VIDEO_TO_PROMPT_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(185);

    await authed(app, user, 'delete', `/api/v1/assets/${video.id}`).expect(200);
    await makePromptWorker().tick();

    const detail = await getDetail(user, job.id);
    expect(detail).toMatchObject({ status: 'failed', errorCode: 'REFERENCE_VIDEO_NOT_FOUND', refunded: true, results: [] });
    expect(detail.errorMessage).toContain('视频');
    expect(await balanceOf(user.workspaceId)).toBe(200);
    const ledger = await prisma.creditLedger.findMany({ where: { workspaceId: user.workspaceId, jobId: job.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    expect(ledger.map((row) => [row.type, row.amount])).toEqual([
      ['CONSUME', -15],
      ['REFUND', 15],
    ]);
    expect(await prisma.generationResult.count({ where: { jobId: job.id } })).toBe(0);
  });
});

describe('视频反推提示词结果的保存、作品库与重新生成', () => {
  it('保存到素材与作品（素材 kind=IMAGE、作品标题“视频反推提示词作品”）；作品库可按来源工具筛选；重新生成扣费且模板一致', async () => {
    const user = await registerUser(app, { nickname: '反推提示词保存用户' });
    const video = await seedAsset(user, { name: '新春活动成片.mp4' });
    const input = { assetId: video.id, purpose: 'remix', focus: 'script' };
    const job = (await submitTool(user, VIDEO_TO_PROMPT_TOOL_KEY, input).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(185);
    await makePromptWorker().tick();
    const detail = await getDetail(user, job.id);
    expect(detail.status).toBe('succeeded');
    const result = detail.results[0] as JobResultDto;
    expect(result.textContent).toContain('复用目标：混剪 · 分析重点：口播文案');

    const saveAsset = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['ASSET'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    const asset = (await authed(app, user, 'get', `/api/v1/assets/${saveAsset.savedAssetId}`).expect(200)).body as AssetDto;
    expect(asset).toMatchObject({ kind: 'IMAGE', mimeType: 'image/png', width: 1080, height: 1440, source: 'GENERATION' });
    expect(asset.name).toContain('视频反推提示词');
    expect(asset.name.endsWith('.png')).toBe(true);
    expect(asset.urls.thumbnail).toContain('/api/v1/files/');

    const saveWork = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['WORK'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    const workId = saveWork.savedWorkId as string;
    expect(workId).toBeTruthy();
    const work = (await authed(app, user, 'get', `/api/v1/works/${workId}`).expect(200)).body as WorkDetailDto;
    expect(work).toMatchObject({
      kind: 'IMAGE',
      title: '视频反推提示词作品',
      sourceToolKey: 'video-to-prompt',
      sourceToolName: '视频反推提示词',
      isDemo: true,
      itemCount: 1,
    });
    const filtered = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?kind=IMAGE&toolKey=video-to-prompt`).expect(200))
      .body as WorkListResponse;
    expect(filtered.items.map((item) => item.id)).toEqual([workId]);

    const regenerated = (
      await submitTool(user, VIDEO_TO_PROMPT_TOOL_KEY, input, { retryOfJobId: job.id }).expect(201)
    ).body as JobDto;
    expect(regenerated).toMatchObject({ retryOfJobId: job.id, status: 'queued', costCredits: 15 });
    expect(await balanceOf(user.workspaceId)).toBe(170);
    await makePromptWorker().tick();
    const regenDetail = await getDetail(user, regenerated.id);
    expect(regenDetail.status).toBe('succeeded');
    expect(regenDetail.results[0]?.textContent).toBe(result.textContent);
    expect(await toolConsentCount(user.workspaceId)).toBe(0);
  });

  it('真实模式（PROVIDER_MODE=real）下视频反推提示词的预估与提交返回 503 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费', async () => {
    const user = await registerUser(app, { nickname: '反推提示词真实模式用户' });
    const video = await seedAsset(user);
    const input = { assetId: video.id, ...VIDEO_INPUT };
    const service = new JobService(
      prisma,
      config,
      queue,
      { leaseTimeoutMs: 5_000, maxAttempts: 3, internalToolsEnabled: true, maxAssetsPerWorkspace: 3, engineMode: 'real' },
      storage,
    );
    await expect(
      service.estimate(user.userId, user.workspaceId, { toolKey: VIDEO_TO_PROMPT_TOOL_KEY, input }),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: VIDEO_TO_PROMPT_TOOL_KEY, input, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });
});
