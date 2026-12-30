import {
  AVATAR_CONSENT_STATEMENT,
  AVATAR_CONSENT_TYPE,
  AVATAR_CONSENT_VERSION,
  AVATAR_TOOL_KEY,
  type AssetDto,
  type JobDetailDto,
  type JobDto,
  type JobEstimateResponse,
  type JobListResponse,
  type JobResultDto,
  type WorkDetailDto,
  type WorkListResponse,
} from '@mfaa/contracts';
import { avatarConsentHash, JobService, JobWorker, type JobHandler, type StorageProvider } from '@mfaa/core';
import { createAvatarToolHandlers, DbJobQueue, MockAvatarProvider } from '@mfaa/integrations';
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

/** 22 个字符 → 按 5 字/秒估算为 5 秒演示视频 */
const SECRET_SCRIPT = '春季新品上市，限时优惠进行中！欢迎来到直播间';
const AVATAR_INPUT = {
  roleId: 'xiaoya',
  voiceId: 'warm-female',
  script: SECRET_SCRIPT,
  speed: 1,
  aspectRatio: '9:16',
  consentConfirmed: true,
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

function makeAvatarWorker(overrides: { handlers?: Map<string, JobHandler>; logs?: WorkerLog[]; maxJobsPerTick?: number } = {}): JobWorker {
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
  const handlers = overrides.handlers ?? createAvatarToolHandlers({ provider: new MockAvatarProvider(storage) });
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

describe('数字人口播（Mock 全流程）与授权确认记录', () => {
  it('预估按文案长度计价；未确认授权或参数非法被拒且不建任务、不扣费、不写授权记录', async () => {
    const user = await registerUser(app, { nickname: '数字人用户' });

    const estimate = (await estimateTool(user, AVATAR_TOOL_KEY, AVATAR_INPUT).expect(200)).body as JobEstimateResponse;
    expect(estimate).toMatchObject({
      toolKey: AVATAR_TOOL_KEY,
      toolName: '数字人',
      costCredits: 15,
      availableCredits: 200,
      sufficient: true,
      isDemo: true,
    });
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await prisma.consentRecord.count({ where: { workspaceId: user.workspaceId, type: AVATAR_CONSENT_TYPE } })).toBe(0);

    const { consentConfirmed: _omitted, ...withoutConsent } = AVATAR_INPUT;
    const invalidInputs: unknown[] = [
      withoutConsent,
      { ...AVATAR_INPUT, consentConfirmed: false },
      { ...AVATAR_INPUT, script: '   ' },
      { ...AVATAR_INPUT, script: '字'.repeat(501) },
      { ...AVATAR_INPUT, roleId: 'unknown-role' },
      { ...AVATAR_INPUT, voiceId: 'unknown-voice' },
      { ...AVATAR_INPUT, aspectRatio: '1:1' },
      { ...AVATAR_INPUT, speed: 0.5 },
      { ...AVATAR_INPUT, speed: 1.6 },
      { ...AVATAR_INPUT, extra: 'not-allowed' },
      {},
    ];
    for (const input of invalidInputs) {
      const submit = await submitTool(user, AVATAR_TOOL_KEY, input).expect(400);
      expect(submit.body.error.code).toBe('VALIDATION_ERROR');
      const est = await estimateTool(user, AVATAR_TOOL_KEY, input).expect(400);
      expect(est.body.error.code).toBe('VALIDATION_ERROR');
    }
    // 文案超过 100 字时按 100 字一档计价
    const longEstimate = (
      await estimateTool(user, AVATAR_TOOL_KEY, { ...AVATAR_INPUT, script: '字'.repeat(101) }).expect(200)
    ).body as JobEstimateResponse;
    expect(longEstimate.costCredits).toBe(30);

    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await prisma.consentRecord.count({ where: { workspaceId: user.workspaceId, type: AVATAR_CONSENT_TYPE } })).toBe(0);
  });

  it('提交扣费并写入授权确认记录（版本、声明原文与哈希）；Worker 合成带演示水印与元数据的 MP4；日志与列表不含文案原文', async () => {
    const user = await registerUser(app, { nickname: '数字人全流程用户' });
    const submitted = (await submitTool(user, AVATAR_TOOL_KEY, AVATAR_INPUT).expect(201)).body as JobDto;
    expect(submitted).toMatchObject({
      toolKey: AVATAR_TOOL_KEY,
      toolName: '数字人',
      status: 'queued',
      isDemo: true,
      providerMode: 'MOCK',
      costCredits: 15,
      refunded: false,
      results: [],
    });
    expect(JSON.stringify(submitted)).not.toContain(SECRET_SCRIPT);
    expect(submitted.inputSummary).toMatchObject({
      roleId: 'xiaoya',
      voiceId: 'warm-female',
      scriptLength: 22,
      speed: 1,
      aspectRatio: '9:16',
      consentConfirmed: true,
    });
    expect(JSON.stringify(submitted.inputSummary)).not.toContain(SECRET_SCRIPT);
    expect(await balanceOf(user.workspaceId)).toBe(185);
    const consumed = await prisma.creditLedger.findMany({
      where: { workspaceId: user.workspaceId, jobId: submitted.id },
    });
    expect(consumed.map((row) => [row.type, row.amount, row.balanceAfter])).toEqual([['CONSUME', -15, 185]]);

    // 授权确认记录：只追加、带文档版本、声明原文与确定性哈希
    const consents = await prisma.consentRecord.findMany({ where: { workspaceId: user.workspaceId, type: AVATAR_CONSENT_TYPE } });
    expect(consents).toHaveLength(1);
    expect(consents[0]).toMatchObject({
      workspaceId: user.workspaceId,
      userId: user.userId,
      jobId: submitted.id,
      type: AVATAR_CONSENT_TYPE,
      documentVersion: AVATAR_CONSENT_VERSION,
      statement: AVATAR_CONSENT_STATEMENT,
      documentHash: avatarConsentHash(),
      revokedAt: null,
    });
    expect(consents[0]?.documentHash).toMatch(/^[0-9a-f]{64}$/);

    const logs: WorkerLog[] = [];
    const worker = makeAvatarWorker({ logs });
    const tick = await worker.tick();
    expect(tick.processed).toBeGreaterThanOrEqual(1);

    const detail = await getDetail(user, submitted.id);
    expect(detail).toMatchObject({ status: 'succeeded', progress: 100, refunded: false, attempts: 1, errorCode: null });
    expect(detail.input).toEqual(AVATAR_INPUT);
    expect(detail.results).toHaveLength(1);

    const result = detail.results[0] as JobResultDto;
    expect(result).toMatchObject({
      sortIndex: 0,
      resultType: 'VIDEO',
      mimeType: 'video/mp4',
      width: 540,
      height: 960,
      durationMs: 5000,
      isDemo: true,
      savedAssetId: null,
      savedWorkId: null,
    });
    expect(result.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.avatar',
      roleId: 'xiaoya',
      voiceId: 'warm-female',
      speed: 1,
      aspectRatio: '9:16',
      durationSeconds: 5,
      hasAudio: false,
      realVoice: false,
    });
    expect(result.urls.content).toContain('/api/v1/files/');
    expect(result.urls.thumbnail).toContain('/api/v1/files/');
    expect(result.urls.download).toContain('/api/v1/files/');

    const content = await fetchBinary(result.urls.content).expect(200);
    expect(content.headers['content-type']).toContain('video/mp4');
    expect(Buffer.isBuffer(content.body)).toBe(true);
    const mp4 = content.body as Buffer;
    expect(mp4.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(mp4.includes(Buffer.from('moov'))).toBe(true);
    expect(mp4.includes(Buffer.from('avc1'))).toBe(true);
    expect(mp4.includes(Buffer.from('Mock'))).toBe(true);
    expect(mp4.includes(Buffer.from('非真实数字人'))).toBe(true);

    const download = await fetchBinary(result.urls.download).expect(200);
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(download.headers['content-disposition']).toContain('filename');
    const thumb = await fetchBinary(result.urls.thumbnail as string).expect(200);
    expect(thumb.headers['content-type']).toContain('image/webp');

    // 列表返回结果但不返回原始输入，且不含文案原文
    const list = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?toolKey=avatar`).expect(200))
      .body as JobListResponse;
    const listItem = list.items.find((item) => item.id === submitted.id);
    expect(listItem?.results).toHaveLength(1);
    expect(listItem && 'input' in listItem).toBe(false);
    expect(JSON.stringify(list)).not.toContain(SECRET_SCRIPT);

    // 调用日志、事件、审计与结果元数据均不含文案原文
    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: submitted.id } });
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({ status: 'succeeded', providerKey: 'mock.avatar', providerMode: 'MOCK', moderated: false });
    expect(invocations[0]?.paramsSummary).toContain('scriptLength');
    expect(invocations[0]?.paramsSummary).not.toContain(SECRET_SCRIPT);
    const events = await prisma.jobEvent.findMany({ where: { jobId: submitted.id } });
    expect(events.some((event) => event.status === 'succeeded' && event.progress === 100)).toBe(true);
    expect(events.some((event) => event.status === 'running' && (event.progress ?? 0) > 0)).toBe(true);
    const audits = await prisma.auditLog.findMany({ where: { resourceType: 'job', resourceId: submitted.id } });
    expect(audits.map((row) => row.action)).toEqual(expect.arrayContaining(['job.submit', 'job.succeeded']));
    const submitAudit = audits.find((row) => row.action === 'job.submit');
    expect(submitAudit?.metaJson).toContain(AVATAR_CONSENT_TYPE);
    expect(submitAudit?.metaJson).toContain(AVATAR_CONSENT_VERSION);
    expect(submitAudit?.metaJson).not.toContain(SECRET_SCRIPT);
    const storedResults = await prisma.generationResult.findMany({ where: { jobId: submitted.id } });
    expect(storedResults).toHaveLength(1);
    for (const text of [
      JSON.stringify(events),
      JSON.stringify(audits),
      JSON.stringify(storedResults.map((row) => row.metaJson)),
      JSON.stringify(logs),
    ]) {
      expect(text).not.toContain(SECRET_SCRIPT);
    }
    expect(logs.map((entry) => entry.event)).toEqual(expect.arrayContaining(['job.running', 'job.succeeded']));

    // 非成员不可查看任务详情
    const outsider = await registerUser(app, { nickname: '外部用户' });
    await authed(app, outsider, 'get', `/api/v1/jobs/${submitted.id}`).expect(404);
  });

  it('重复的 clientRequestId 幂等返回同一任务，不重复扣费也不重复写授权记录', async () => {
    const user = await registerUser(app, { nickname: '幂等用户' });
    const clientRequestId = crypto.randomUUID();
    const first = (
      await authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs`)
        .send({ toolKey: AVATAR_TOOL_KEY, input: AVATAR_INPUT, clientRequestId })
        .expect(201)
    ).body as JobDto;
    const second = (
      await authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs`)
        .send({ toolKey: AVATAR_TOOL_KEY, input: AVATAR_INPUT, clientRequestId })
        .expect(201)
    ).body as JobDto;
    expect(second.id).toBe(first.id);
    expect(await balanceOf(user.workspaceId)).toBe(185);
    expect(
      await prisma.consentRecord.count({ where: { workspaceId: user.workspaceId, jobId: first.id, type: AVATAR_CONSENT_TYPE } }),
    ).toBe(1);

    // 清理：执行排队任务
    await makeAvatarWorker().tick();
  });
});

describe('数字人结果的保存、作品库与重新生成', () => {
  it('保存到素材与作品：素材/作品 kind 为 VIDEO，带封面缩略图与时长；作品库可按类型与来源工具筛选', async () => {
    const user = await registerUser(app, { nickname: '数字人保存用户' });
    const job = (await submitTool(user, AVATAR_TOOL_KEY, AVATAR_INPUT).expect(201)).body as JobDto;
    await makeAvatarWorker().tick();
    const detail = await getDetail(user, job.id);
    expect(detail.status).toBe('succeeded');
    const result = detail.results[0] as JobResultDto;

    // 1) 保存到素材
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
      durationMs: 5000,
      source: 'GENERATION',
      category: 'GENERAL',
    });
    expect(asset.name).toContain('数字人');
    expect(asset.name.endsWith('.mp4')).toBe(true);
    expect(asset.urls.thumbnail).toContain('/api/v1/files/');
    const assetContent = await fetchBinary(asset.urls.content).expect(200);
    expect(assetContent.headers['content-type']).toContain('video/mp4');
    const assetThumb = await fetchBinary(asset.urls.thumbnail as string).expect(200);
    expect(assetThumb.headers['content-type']).toContain('image/webp');
    // 保存不改变额度与流水
    expect(await balanceOf(user.workspaceId)).toBe(185);

    // 2) 保存到作品（自动确保素材存在）：同一任务的素材归入同一作品
    const saveWork = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/results/${result.id}/save`).send({ targets: ['WORK'] }).expect(200)
    ).body as { savedAssetId: string | null; savedWorkId: string | null };
    expect(saveWork.savedWorkId).toBeTruthy();
    expect(saveWork.savedAssetId).toBe(saveAsset.savedAssetId);
    // 重复保存幂等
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
    });
    expect(storedWork?.title).toBe('数字人：春季新品上市，限时优惠进行中！欢迎来…');
    expect(storedWork?.items).toHaveLength(1);

    const work = (await authed(app, user, 'get', `/api/v1/works/${workId}`).expect(200)).body as WorkDetailDto;
    expect(work).toMatchObject({
      kind: 'VIDEO',
      sourceToolKey: 'avatar',
      sourceToolName: '数字人',
      isDemo: true,
      itemCount: 1,
    });
    expect(work.cover?.thumbnailUrl).toContain('/api/v1/files/');
    expect(work.items[0]).toMatchObject({ kind: 'VIDEO', mimeType: 'video/mp4' });
    expect(work.items[0]?.urls.thumbnail).toContain('/api/v1/files/');

    // 作品库筛选：type=VIDEO 命中，type=IMAGE 为空，toolKey=avatar 命中
    const videoWorks = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?kind=VIDEO`).expect(200))
      .body as WorkListResponse;
    expect(videoWorks.items.map((item) => item.id)).toEqual([workId]);
    const imageWorks = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?kind=IMAGE`).expect(200))
      .body as WorkListResponse;
    expect(imageWorks.items).toHaveLength(0);
    const avatarWorks = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?toolKey=avatar`).expect(200))
      .body as WorkListResponse;
    expect(avatarWorks.items.map((item) => item.id)).toEqual([workId]);

    // 删除素材后封面回退为空（作品条目仍存在但无可用素材）
    await authed(app, user, 'delete', `/api/v1/assets/${saveAsset.savedAssetId}`).expect(200);
    const afterAssetDelete = (await authed(app, user, 'get', `/api/v1/works/${workId}`).expect(200)).body as WorkDetailDto;
    expect(afterAssetDelete.items).toHaveLength(0);
    expect(afterAssetDelete.cover).toBeNull();
  });

  it('重新生成（retryOfJobId）创建新任务并为新任务写入新的授权确认记录', async () => {
    const user = await registerUser(app, { nickname: '数字人重新生成用户' });
    const first = (await submitTool(user, AVATAR_TOOL_KEY, AVATAR_INPUT).expect(201)).body as JobDto;
    await makeAvatarWorker().tick();
    expect((await getDetail(user, first.id)).status).toBe('succeeded');

    const regenerated = (
      await submitTool(user, AVATAR_TOOL_KEY, AVATAR_INPUT, { retryOfJobId: first.id }).expect(201)
    ).body as JobDto;
    expect(regenerated.id).not.toBe(first.id);
    expect(regenerated.retryOfJobId).toBe(first.id);
    expect(await balanceOf(user.workspaceId)).toBe(170);

    const consents = await prisma.consentRecord.findMany({
      where: { workspaceId: user.workspaceId, type: AVATAR_CONSENT_TYPE },
      orderBy: { createdAt: 'asc' },
    });
    expect(consents.map((row) => row.jobId)).toEqual([first.id, regenerated.id]);
    expect(new Set(consents.map((row) => row.documentHash)).size).toBe(1);

    await makeAvatarWorker().tick();
    const detail = await getDetail(user, regenerated.id);
    expect(detail.status).toBe('succeeded');
    expect(detail.retryOfJobId).toBe(first.id);
    expect(detail.results).toHaveLength(1);
  });

  it('取消排队中的数字人任务：额度退回，授权确认记录保留以追溯', async () => {
    const user = await registerUser(app, { nickname: '数字人取消用户' });
    const job = (await submitTool(user, AVATAR_TOOL_KEY, AVATAR_INPUT).expect(201)).body as JobDto;
    expect(await balanceOf(user.workspaceId)).toBe(185);
    const cancelled = (await authed(app, user, 'post', `/api/v1/jobs/${job.id}/cancel`).expect(200)).body as JobDto;
    expect(cancelled).toMatchObject({ status: 'cancelled', refunded: true });
    expect(await balanceOf(user.workspaceId)).toBe(200);
    // 取消后 Worker 不再处理
    const tick = await makeAvatarWorker().tick();
    expect(tick.processed).toBe(0);
    const detail = await getDetail(user, job.id);
    expect(detail).toMatchObject({ status: 'cancelled', refunded: true, results: [] });
    expect(
      await prisma.consentRecord.count({ where: { workspaceId: user.workspaceId, jobId: job.id, type: AVATAR_CONSENT_TYPE } }),
    ).toBe(1);
  });

  it('真实模式（PROVIDER_MODE=real）下数字人的预估与提交返回 503 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费、不写授权记录', async () => {
    const user = await registerUser(app, { nickname: '数字人真实模式用户' });
    const service = new JobService(
      prisma,
      config,
      queue,
      { leaseTimeoutMs: 5_000, maxAttempts: 3, internalToolsEnabled: true, maxAssetsPerWorkspace: 3, engineMode: 'real' },
      storage,
    );
    await expect(
      service.estimate(user.userId, user.workspaceId, { toolKey: AVATAR_TOOL_KEY, input: AVATAR_INPUT }),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: AVATAR_TOOL_KEY, input: AVATAR_INPUT, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED', status: 503 });
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await prisma.consentRecord.count({ where: { workspaceId: user.workspaceId, type: AVATAR_CONSENT_TYPE } })).toBe(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });
});
