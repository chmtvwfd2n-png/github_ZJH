import {
  IMAGE_TO_IMAGE_TOOL_KEY,
  TEXT_TO_IMAGE_TOOL_KEY,
  JobService,
  JobWorker,
  type StorageProvider,
} from '@mfaa/core';
import type {
  AssetDto,
  JobDetailDto,
  JobDto,
  JobResultSaveResponse,
  WorkDetailDto,
  WorkDto,
  WorkListResponse,
} from '@mfaa/contracts';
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

const binaryParser = (
  res: NodeJS.ReadableStream & { on: (event: string, cb: (chunk: Buffer) => void) => void },
  callback: (err: Error | null, body: Buffer) => void,
): void => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

function fetchBinary(url: string): request.Test {
  return request(app.getHttpServer()).get(url).buffer(true).parse(binaryParser as never);
}

function makeImageWorker(): JobWorker {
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
  const handlers = createImageToolHandlers({ prisma, storage, provider: new MockImageProvider(storage) });
  return new JobWorker(queue, jobService, handlers, {
    leaseTimeoutMs: 5_000,
    heartbeatIntervalMs: 40,
    pollIntervalMs: 10,
    maxJobsPerTick: 20,
    storage,
  });
}

function submitTool(user: TestUser, toolKey: string, input: unknown) {
  return authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs`).send({
    toolKey,
    input,
    clientRequestId: crypto.randomUUID(),
  });
}

async function getDetail(user: TestUser, jobId: string): Promise<JobDetailDto> {
  return (await authed(app, user, 'get', `/api/v1/jobs/${jobId}`).expect(200)).body as JobDetailDto;
}

async function saveResult(
  user: TestUser,
  jobId: string,
  resultId: string,
  targets: Array<'ASSET' | 'WORK'>,
): Promise<JobResultSaveResponse> {
  return (await authed(app, user, 'post', `/api/v1/jobs/${jobId}/results/${resultId}/save`).send({ targets }).expect(200))
    .body as JobResultSaveResponse;
}

async function seedImageAsset(user: TestUser): Promise<string> {
  const id = crypto.randomUUID();
  const bytes = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 120, g: 90, b: 220 } } })
    .png()
    .toBuffer();
  const key = `workspaces/${user.workspaceId}/assets/test/${id}/original.png`;
  await storage.putBuffer(key, bytes, 'image/png');
  await prisma.asset.create({
    data: {
      id,
      workspaceId: user.workspaceId,
      uploaderId: user.userId,
      kind: 'IMAGE',
      originalName: '参考图.png',
      mimeType: 'image/png',
      sizeBytes: bytes.length,
      storageKey: key,
      source: 'UPLOAD',
    },
  });
  return id;
}

/** 走完整流程：提交文生图任务 → Worker 生成 → 保存全部结果到作品，返回作品与素材 ID */
async function createTextToImageWork(
  user: TestUser,
  prompt: string,
  count = 2,
): Promise<{ job: JobDto; detail: JobDetailDto; workId: string; assetIds: string[] }> {
  const input = { prompt, aspectRatio: '1:1', style: 'poster', count };
  const job = (await submitTool(user, TEXT_TO_IMAGE_TOOL_KEY, input).expect(201)).body as JobDto;
  await makeImageWorker().tick();
  const detail = await getDetail(user, job.id);
  if (detail.status !== 'succeeded' || detail.results.length !== count) {
    throw new Error(`任务未按预期完成：${detail.status} / ${detail.results.length}`);
  }
  const assetIds: string[] = [];
  let workId = '';
  for (const result of detail.results) {
    const saved = await saveResult(user, job.id, result.id, ['WORK']);
    workId = saved.savedWorkId ?? workId;
    if (saved.savedAssetId) {
      assetIds.push(saved.savedAssetId);
    }
  }
  return { job, detail, workId, assetIds };
}

async function listWorks(user: TestUser, query = ''): Promise<WorkListResponse> {
  return (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works${query}`).expect(200))
    .body as WorkListResponse;
}

async function getWork(user: TestUser, workId: string): Promise<WorkDetailDto> {
  return (await authed(app, user, 'get', `/api/v1/works/${workId}`).expect(200)).body as WorkDetailDto;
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

describe('作品列表与详情', () => {
  it('保存到作品后列表与详情可见：封面、来源工具、演示标识、素材条目与下载地址', async () => {
    const user = await registerUser(app, { nickname: '作品用户' });
    const work = await createTextToImageWork(user, '春季新品上市海报，清新紫色调', 2);

    const list = await listWorks(user);
    expect(list.items).toHaveLength(1);
    const item = list.items[0] as WorkDto;
    expect(item).toMatchObject({
      id: work.workId,
      workspaceId: user.workspaceId,
      kind: 'IMAGE',
      sourceJobId: work.job.id,
      sourceToolKey: 'text-to-image',
      sourceToolName: '文生图',
      isDemo: true,
      isFavorite: false,
      itemCount: 2,
    });
    expect(item.title).toContain('文生图');
    expect(item.title).toContain('春季新品上市海报');
    expect(item.cover).toMatchObject({ assetId: work.assetIds[0] });
    expect(item.cover?.url).toContain('/api/v1/files/');
    expect(item.cover?.thumbnailUrl).toContain('/api/v1/files/');

    // 封面缩略图可访问
    const coverThumb = await fetchBinary(item.cover?.thumbnailUrl as string).expect(200);
    expect(coverThumb.headers['content-type']).toContain('image/webp');
    const coverFull = await fetchBinary(item.cover?.url as string).expect(200);
    expect(coverFull.headers['content-type']).toContain('image/png');

    // 详情包含结果素材与下载地址
    const detail = (await authed(app, user, 'get', `/api/v1/works/${work.workId}`).expect(200)).body as WorkDetailDto;
    expect(detail.items).toHaveLength(2);
    expect(detail.items.map((entry) => entry.assetId)).toEqual(work.assetIds);
    for (const [index, entry] of detail.items.entries()) {
      expect(entry).toMatchObject({
        sortIndex: index,
        kind: 'IMAGE',
        mimeType: 'image/png',
        width: 1024,
        height: 1024,
      });
      expect(entry.name).toContain('文生图');
      expect(entry.urls.content).toContain('/api/v1/files/');
      expect(entry.urls.download).toContain('/api/v1/files/');
    }
    const content = await fetchBinary(detail.items[0]?.urls.content as string).expect(200);
    expect(content.headers['content-type']).toContain('image/png');
    expect(content.body.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const download = await fetchBinary(detail.items[0]?.urls.download as string).expect(200);
    expect(download.headers['content-disposition']).toContain('attachment');
  });

  it('筛选与分页：按来源工具、收藏、关键词、类型筛选；游标分页；非法参数 400', async () => {
    const user = await registerUser(app, { nickname: '筛选用户' });
    const referenceId = await seedImageAsset(user);
    // 作品 1：文生图
    const t2i = await createTextToImageWork(user, '红色春季海报，限时优惠', 1);
    // 作品 2：图生图
    const i2iInput = { assetId: referenceId, prompt: '蓝色国潮门店，节日氛围', strength: 0.7, style: 'guochao' };
    const i2iJob = (await submitTool(user, IMAGE_TO_IMAGE_TOOL_KEY, i2iInput).expect(201)).body as JobDto;
    await makeImageWorker().tick();
    const i2iDetail = await getDetail(user, i2iJob.id);
    const i2iSaved = await saveResult(user, i2iJob.id, i2iDetail.results[0]!.id, ['WORK']);
    const work2Id = i2iSaved.savedWorkId as string;

    // 全部：按创建时间倒序
    const all = await listWorks(user);
    expect(all.items.map((entry) => entry.id)).toEqual([work2Id, t2i.workId]);
    const i2iWork = all.items[0] as WorkDto;
    expect(i2iWork).toMatchObject({ sourceToolKey: 'image-to-image', sourceToolName: '图生图', isDemo: true, itemCount: 1 });

    // 来源工具
    expect((await listWorks(user, '?toolKey=text-to-image')).items.map((entry) => entry.id)).toEqual([t2i.workId]);
    expect((await listWorks(user, '?toolKey=image-to-image')).items.map((entry) => entry.id)).toEqual([work2Id]);
    expect((await listWorks(user, '?toolKey=text-to-video')).items).toEqual([]);

    // 关键词
    expect((await listWorks(user, `?q=${encodeURIComponent('春季')}`)).items.map((entry) => entry.id)).toEqual([t2i.workId]);
    expect((await listWorks(user, `?q=${encodeURIComponent('不存在关键词')}`)).items).toEqual([]);

    // 类型
    expect((await listWorks(user, '?kind=IMAGE')).items).toHaveLength(2);
    expect((await listWorks(user, '?kind=AUDIO')).items).toEqual([]);

    // 收藏筛选
    await authed(app, user, 'patch', `/api/v1/works/${t2i.workId}`).send({ isFavorite: true }).expect(200);
    expect((await listWorks(user, '?favorite=true')).items.map((entry) => entry.id)).toEqual([t2i.workId]);
    expect((await listWorks(user, '?favorite=false')).items.map((entry) => entry.id)).toEqual([work2Id]);
    expect((await listWorks(user)).items.find((entry) => entry.id === t2i.workId)?.isFavorite).toBe(true);

    // 组合筛选：收藏 + 来源工具
    expect((await listWorks(user, '?favorite=true&toolKey=image-to-image')).items).toEqual([]);

    // 游标分页
    const page1 = await listWorks(user, '?limit=1');
    expect(page1.items.map((entry) => entry.id)).toEqual([work2Id]);
    expect(page1.nextCursor).toBe(work2Id);
    const page2 = await listWorks(user, `?limit=1&cursor=${page1.nextCursor}`);
    expect(page2.items.map((entry) => entry.id)).toEqual([t2i.workId]);
    expect(page2.nextCursor).toBeNull();

    // 非法参数
    await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?cursor=not-a-uuid`).expect(400);
    await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?favorite=maybe`).expect(400);
    await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/works?kind=DOCUMENT`).expect(400);
    const outsider = await registerUser(app, { nickname: '外部用户' });
    const foreignCursor = await authed(app, outsider, 'get', `/api/v1/workspaces/${outsider.workspaceId}/works?cursor=${t2i.workId}`).expect(400);
    expect(foreignCursor.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('作品重命名、收藏、封面回退与再次创作上下文', () => {
  it('重命名与收藏生效并写审计；非法更新被拒；素材删除后封面回退到剩余素材', async () => {
    const user = await registerUser(app, { nickname: '作品编辑用户' });
    const work = await createTextToImageWork(user, '国潮中秋礼盒海报，红金配色', 2);
    const initial = await getWork(user, work.workId);
    expect(initial.title).toContain('文生图');
    expect(initial.title).toContain('国潮中秋礼盒海报');

    // 重命名
    const renamed = (
      await authed(app, user, 'patch', `/api/v1/works/${work.workId}`).send({ title: '  中秋主视觉  ' }).expect(200)
    ).body as WorkDetailDto;
    expect(renamed.title).toBe('中秋主视觉');
    expect(renamed.isFavorite).toBe(false);
    expect(renamed.createdAt).toBe(initial.createdAt);
    expect(renamed.updatedAt >= initial.updatedAt).toBe(true);

    // 收藏
    const favorited = (
      await authed(app, user, 'patch', `/api/v1/works/${work.workId}`).send({ isFavorite: true }).expect(200)
    ).body as WorkDetailDto;
    expect(favorited).toMatchObject({ title: '中秋主视觉', isFavorite: true });

    // 同时修改
    const both = (
      await authed(app, user, 'patch', `/api/v1/works/${work.workId}`).send({ title: '中秋礼盒主视觉', isFavorite: false }).expect(200)
    ).body as WorkDetailDto;
    expect(both).toMatchObject({ title: '中秋礼盒主视觉', isFavorite: false });

    // 非法更新
    await authed(app, user, 'patch', `/api/v1/works/${work.workId}`).send({}).expect(400);
    await authed(app, user, 'patch', `/api/v1/works/${work.workId}`).send({ title: '   ' }).expect(400);
    await authed(app, user, 'patch', `/api/v1/works/${work.workId}`).send({ title: 'x'.repeat(61) }).expect(400);
    await authed(app, user, 'patch', `/api/v1/works/${work.workId}`).send({ isFavorite: 'yes' }).expect(400);
    await authed(app, user, 'patch', `/api/v1/works/${crypto.randomUUID()}`).send({ isFavorite: true }).expect(404);

    const audits = await prisma.auditLog.findMany({ where: { resourceType: 'work', resourceId: work.workId } });
    expect(audits.map((row) => row.action)).toEqual(expect.arrayContaining(['work.update']));
    expect(JSON.stringify(audits)).toContain('isFavorite');

    // 再次创作上下文：来源任务与原始输入可读取
    const detail = (await authed(app, user, 'get', `/api/v1/works/${work.workId}`).expect(200)).body as WorkDetailDto;
    expect(detail).toMatchObject({ sourceJobId: work.job.id, sourceToolKey: 'text-to-image', sourceToolName: '文生图', isDemo: true });
    const sourceJob = await getDetail(user, work.job.id);
    expect(sourceJob.input).toEqual({ prompt: '国潮中秋礼盒海报，红金配色', aspectRatio: '1:1', style: 'poster', count: 2 });

    // 删除第一个素材后：条目与计数减少，封面回退到第二个素材
    const [firstAssetId, secondAssetId] = work.assetIds;
    await authed(app, user, 'delete', `/api/v1/assets/${firstAssetId}`).expect(200);
    const afterFirstDelete = (await authed(app, user, 'get', `/api/v1/works/${work.workId}`).expect(200)).body as WorkDetailDto;
    expect(afterFirstDelete.itemCount).toBe(1);
    expect(afterFirstDelete.items.map((entry) => entry.assetId)).toEqual([secondAssetId]);
    expect(afterFirstDelete.cover?.assetId).toBe(secondAssetId);
    const listed = (await listWorks(user)).items.find((entry) => entry.id === work.workId);
    expect(listed).toMatchObject({ itemCount: 1, cover: { assetId: secondAssetId } });

    // 再删除第二个素材：封面为 null、条目为空，但作品记录仍在
    await authed(app, user, 'delete', `/api/v1/assets/${secondAssetId}`).expect(200);
    const afterBothDelete = (await authed(app, user, 'get', `/api/v1/works/${work.workId}`).expect(200)).body as WorkDetailDto;
    expect(afterBothDelete).toMatchObject({ itemCount: 0, items: [], cover: null });
    const listedEmpty = (await listWorks(user)).items.find((entry) => entry.id === work.workId);
    expect(listedEmpty).toMatchObject({ itemCount: 0, cover: null });
  });
});

describe('删除作品与权限隔离', () => {
  it('删除作品为软删除：列表与计数更新、素材保留、再次删除 404；删除后可重新保存结果生成新作品', async () => {
    const user = await registerUser(app, { nickname: '删除作品用户' });
    const work = await createTextToImageWork(user, '删除测试作品', 1);
    const assetId = work.assetIds[0] as string;

    const deleted = (
      await authed(app, user, 'delete', `/api/v1/works/${work.workId}`).expect(200)
    ).body as { deleted: boolean; id: string };
    expect(deleted).toEqual({ deleted: true, id: work.workId });

    await authed(app, user, 'get', `/api/v1/works/${work.workId}`).expect(404);
    expect((await listWorks(user)).items).toEqual([]);
    const usage = (
      await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200)
    ).body as { workCount: number; assetCount: number };
    expect(usage).toMatchObject({ workCount: 0, assetCount: 1 });

    // 素材仍然保留在素材库
    const asset = (await authed(app, user, 'get', `/api/v1/assets/${assetId}`).expect(200)).body as AssetDto;
    expect(asset.source).toBe('GENERATION');
    await fetchBinary(asset.urls.content).expect(200);

    // 数据库为软删除并写审计
    const row = await prisma.work.findUnique({ where: { id: work.workId } });
    expect(row?.deletedAt).not.toBeNull();
    const audits = await prisma.auditLog.findMany({ where: { resourceType: 'work', resourceId: work.workId } });
    expect(audits.map((entry) => entry.action)).toContain('work.delete');

    // 再次删除 404，修改 404
    await authed(app, user, 'delete', `/api/v1/works/${work.workId}`).expect(404);
    await authed(app, user, 'patch', `/api/v1/works/${work.workId}`).send({ isFavorite: true }).expect(404);

    // 对已删除作品对应的结果再次“保存到作品”：创建新作品
    const resultId = work.detail.results[0]!.id;
    const resaved = await saveResult(user, work.job.id, resultId, ['WORK']);
    expect(resaved.savedWorkId).toBeTruthy();
    expect(resaved.savedWorkId).not.toBe(work.workId);
    const listAfter = await listWorks(user);
    expect(listAfter.items.map((entry) => entry.id)).toEqual([resaved.savedWorkId]);
    expect((await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200)).body.workCount).toBe(1);
  });

  it('权限隔离：非成员不能列出、查看、修改或删除他人作品', async () => {
    const owner = await registerUser(app, { nickname: '作品所有者' });
    const outsider = await registerUser(app, { nickname: '外部用户' });
    const work = await createTextToImageWork(owner, '私密作品海报', 1);
    const initial = await getWork(owner, work.workId);

    await authed(app, outsider, 'get', `/api/v1/workspaces/${owner.workspaceId}/works`).expect(404);
    await authed(app, outsider, 'get', `/api/v1/works/${work.workId}`).expect(404);
    await authed(app, outsider, 'patch', `/api/v1/works/${work.workId}`).send({ isFavorite: true }).expect(404);
    await authed(app, outsider, 'patch', `/api/v1/works/${work.workId}`).send({ title: '篡改' }).expect(404);
    await authed(app, outsider, 'delete', `/api/v1/works/${work.workId}`).expect(404);

    const stillThere = (await authed(app, owner, 'get', `/api/v1/works/${work.workId}`).expect(200)).body as WorkDetailDto;
    expect(stillThere).toMatchObject({ isFavorite: false, title: initial.title });
    expect((await listWorks(outsider)).items).toEqual([]);
  });
});
