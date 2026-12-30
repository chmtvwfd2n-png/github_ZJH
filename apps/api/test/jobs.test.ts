import {
  JobService,
  JobWorker,
  MOCK_ECHO_COST_CREDITS,
  MOCK_ECHO_TOOL_KEY,
  type HeartbeatTarget,
  type JobQueue,
  type JobWorkerOptions,
  type StorageProvider,
} from '@mfaa/core';
import type { JobDto, JobEstimateResponse, JobEventsResponse, JobListResponse } from '@mfaa/contracts';
import { DbJobQueue, MockEchoHandler } from '@mfaa/integrations';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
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

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(condition: () => Promise<boolean>, timeoutMs = 4000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await condition()) {
      return;
    }
    await sleep(15);
  }
  throw new Error('waitFor 超时');
}

interface WorkerLog {
  event: string;
  data: Record<string, unknown>;
}

function makeWorker(overrides: Partial<JobWorkerOptions> = {}, logs?: WorkerLog[]): JobWorker {
  const jobService = new JobService(
    prisma,
    config,
    queue,
    {
      leaseTimeoutMs: 5_000,
      maxAttempts: 3,
      internalToolsEnabled: true,
      maxAssetsPerWorkspace: 3,
    },
    storage,
  );
  const handlers = new Map([[MOCK_ECHO_TOOL_KEY, new MockEchoHandler()]]);
  return new JobWorker(queue, jobService, handlers, {
    leaseTimeoutMs: 5_000,
    heartbeatIntervalMs: 40,
    pollIntervalMs: 10,
    maxJobsPerTick: 50,
    logger: (event, data) => logs?.push({ event, data }),
    ...overrides,
  });
}

function submitJob(
  user: TestUser,
  input: unknown,
  options: { clientRequestId?: string; toolKey?: string; workspaceId?: string } = {},
) {
  return authed(app, user, 'post', `/api/v1/workspaces/${options.workspaceId ?? user.workspaceId}/jobs`).send({
    toolKey: options.toolKey ?? MOCK_ECHO_TOOL_KEY,
    input,
    clientRequestId: options.clientRequestId ?? crypto.randomUUID(),
  });
}

async function balanceOf(workspaceId: string): Promise<number> {
  const account = await prisma.creditAccount.findUniqueOrThrow({ where: { workspaceId } });
  return account.available;
}

/** 仅返回任务产生的额度流水（CONSUME / REFUND），不含注册赠送的 GRANT。 */
async function ledgerOf(workspaceId: string, jobId?: string) {
  return prisma.creditLedger.findMany({
    where: { workspaceId, type: { in: ['CONSUME', 'REFUND'] }, ...(jobId ? { jobId } : {}) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

async function jobAuditActions(jobId: string): Promise<string[]> {
  const rows = await prisma.auditLog.findMany({ where: { resourceType: 'job', resourceId: jobId } });
  return rows.map((row) => row.action);
}

const FAST_INPUT = { text: '回显测试', delayMs: 0, steps: 1 };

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

describe('任务预估与提交校验', () => {
  it('预估返回服务端计价与余额，不创建任务也不扣费；非法输入与未开放工具被拒', async () => {
    const user = await registerUser(app, { nickname: '预估用户' });

    const estimate = await authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs/estimate`)
      .send({ toolKey: MOCK_ECHO_TOOL_KEY, input: FAST_INPUT })
      .expect(200);
    const body = estimate.body as JobEstimateResponse;
    expect(body).toMatchObject({
      toolKey: MOCK_ECHO_TOOL_KEY,
      toolName: '内部回显测试（模拟）',
      costCredits: MOCK_ECHO_COST_CREDITS,
      availableCredits: 200,
      sufficient: true,
      isDemo: true,
    });

    const invalid = await authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs/estimate`)
      .send({ toolKey: MOCK_ECHO_TOOL_KEY, input: { text: '   ', unexpected: 1 } })
      .expect(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    for (const toolKey of ['video-swap', 'not-a-tool']) {
      const unavailable = await authed(app, user, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs/estimate`)
        .send({ toolKey, input: {} })
        .expect(400);
      expect(unavailable.body.error.code).toBe('TOOL_NOT_AVAILABLE');
    }

    // 非成员访问他人工作空间统一 404
    const outsider = await registerUser(app, { nickname: '外部用户' });
    await authed(app, outsider, 'post', `/api/v1/workspaces/${user.workspaceId}/jobs/estimate`)
      .send({ toolKey: MOCK_ECHO_TOOL_KEY, input: FAST_INPUT })
      .expect(404);

    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await ledgerOf(user.workspaceId)).toHaveLength(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });

  it('提交被拒（非法输入/未开放工具/非成员）时不创建任务、不扣费', async () => {
    const user = await registerUser(app, { nickname: '校验用户' });
    const outsider = await registerUser(app, { nickname: '外部用户' });

    await submitJob(user, { text: '' }).expect(400);
    await submitJob(user, FAST_INPUT, { toolKey: 'video-swap' }).expect(400);
    await submitJob(outsider, FAST_INPUT, { workspaceId: user.workspaceId }).expect(404);

    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await ledgerOf(user.workspaceId)).toHaveLength(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });
});

describe('提交幂等与扣费', () => {
  it('同一 clientRequestId 只扣一次并返回同一任务；同键不同请求返回 409', async () => {
    const user = await registerUser(app, { nickname: '幂等用户' });
    const clientRequestId = crypto.randomUUID();
    const secretText = '绝密提示词-仅用于验证审计与日志脱敏-9f3a';
    const input = { text: secretText, delayMs: 0, steps: 1 };

    const first = await submitJob(user, input, { clientRequestId }).expect(201);
    const job = first.body as JobDto;
    expect(job).toMatchObject({
      workspaceId: user.workspaceId,
      toolKey: MOCK_ECHO_TOOL_KEY,
      status: 'queued',
      progress: 0,
      isDemo: true,
      providerMode: 'MOCK',
      costCredits: MOCK_ECHO_COST_CREDITS,
      refunded: false,
      attempts: 0,
      maxAttempts: 3,
      errorCode: null,
      errorMessage: null,
      retryOfJobId: null,
      inputSummary: { textLength: Array.from(secretText).length, steps: 1, delayMs: 0, failure: 'none' },
    });
    expect(JSON.stringify(job)).not.toContain(secretText);
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);

    // 重复提交同一请求：返回同一任务，不再次扣费
    const duplicate = await submitJob(user, input, { clientRequestId }).expect(201);
    expect((duplicate.body as JobDto).id).toBe(job.id);
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);
    const ledger = await ledgerOf(user.workspaceId, job.id);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({
      type: 'CONSUME',
      amount: -MOCK_ECHO_COST_CREDITS,
      balanceAfter: 200 - MOCK_ECHO_COST_CREDITS,
      jobId: job.id,
      idempotencyKey: `job:${job.id}:consume`,
    });

    // 同键不同请求：409，不扣费
    const conflict = await submitJob(user, { text: '不同的内容', delayMs: 0, steps: 1 }, { clientRequestId }).expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(1);

    // 审计与事件日志不含原文
    const audits = await prisma.auditLog.findMany({ where: { resourceType: 'job', resourceId: job.id } });
    expect(audits.map((row) => row.action)).toContain('job.submit');
    expect(JSON.stringify(audits)).not.toContain(secretText);
    const events = await prisma.jobEvent.findMany({ where: { jobId: job.id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ status: 'queued', progress: 0 });
    expect(JSON.stringify(events)).not.toContain(secretText);

    // 收尾：处理掉本用例留下的排队任务
    await makeWorker().tick();
  });

  it('并发的重复 clientRequestId 只扣一次费', async () => {
    const user = await registerUser(app, { nickname: '并发幂等用户' });
    const clientRequestId = crypto.randomUUID();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => submitJob(user, FAST_INPUT, { clientRequestId })),
    );
    const ids = new Set<string>();
    for (const response of responses) {
      expect([200, 201]).toContain(response.status);
      ids.add((response.body as JobDto).id);
    }
    expect(ids.size).toBe(1);
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);
    expect(await ledgerOf(user.workspaceId)).toHaveLength(1);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(1);

    await makeWorker().tick();
  });

  it('并发提交不会产生负余额：仅余额足够的请求成功', async () => {
    const user = await registerUser(app, { nickname: '并发扣费用户' });
    // 初始 200 点，每单 10 点：最多 20 单成功
    const responses = await Promise.all(Array.from({ length: 25 }, () => submitJob(user, FAST_INPUT)));
    const statusCounts: Record<string, number> = {};
    for (const response of responses) {
      const key = `${response.status}:${response.body?.error?.code ?? 'ok'}`;
      statusCounts[key] = (statusCounts[key] ?? 0) + 1;
    }
    const succeeded = responses.filter((response) => response.status === 201);
    const rejected = responses.filter((response) => response.status === 402);
    expect(succeeded, `状态分布 ${JSON.stringify(statusCounts)}`).toHaveLength(20);
    expect(rejected).toHaveLength(5);
    for (const response of rejected) {
      expect(response.body.error.code).toBe('INSUFFICIENT_CREDITS');
    }
    expect(await balanceOf(user.workspaceId)).toBe(0);
    const ledger = await ledgerOf(user.workspaceId);
    expect(ledger).toHaveLength(20);
    expect(ledger.every((row) => row.type === 'CONSUME' && row.amount === -MOCK_ECHO_COST_CREDITS)).toBe(true);
    expect(ledger.every((row) => row.balanceAfter >= 0)).toBe(true);
    expect(ledger.reduce((sum, row) => sum + row.amount, 0)).toBe(-200);
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(20);

    // 余额为 0 后再次提交：402 且不创建任务
    const extra = await submitJob(user, FAST_INPUT).expect(402);
    expect(extra.body.error.code).toBe('INSUFFICIENT_CREDITS');
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(20);

    // 收尾：处理掉本用例留下的 20 个排队任务
    const drained = await makeWorker().tick();
    expect(drained.processed).toBe(20);
    expect(await balanceOf(user.workspaceId)).toBe(0);
  });
});

describe('Worker 执行、事件与调用日志', () => {
  it('queued → running → succeeded：进度事件完整，调用日志与 Worker 日志不含原文', async () => {
    const user = await registerUser(app, { nickname: '执行用户' });
    const secretText = '这是一段绝不能出现在日志里的完整提示词-77c1';
    const job = (await submitJob(user, { text: secretText, delayMs: 0, steps: 2 }).expect(201)).body as JobDto;

    const logs: WorkerLog[] = [];
    const worker = makeWorker({}, logs);
    const result = await worker.tick();
    expect(result.processed).toBeGreaterThanOrEqual(1);

    const detail = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(detail).toMatchObject({
      status: 'succeeded',
      progress: 100,
      attempts: 1,
      refunded: false,
      errorCode: null,
      errorMessage: null,
    });
    expect(detail.startedAt).not.toBeNull();
    expect(detail.finishedAt).not.toBeNull();

    const events = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}/events`).expect(200)).body as JobEventsResponse;
    expect(events.items.map((item) => item.status)).toEqual(['queued', 'running', 'running', 'running', 'succeeded']);
    expect(events.items.map((item) => item.progress)).toEqual([0, 0, 45, 90, 100]);
    expect(JSON.stringify(events)).not.toContain(secretText);

    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);
    const ledger = await ledgerOf(user.workspaceId, job.id);
    expect(ledger.map((row) => row.type)).toEqual(['CONSUME']);

    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: job.id } });
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({
      attempt: 1,
      status: 'succeeded',
      providerKey: 'mock',
      providerMode: 'MOCK',
      moderated: false,
      costCredits: MOCK_ECHO_COST_CREDITS,
      errorCode: null,
    });
    expect(invocations[0]?.paramsSummary).toContain('textLength');
    expect(invocations[0]?.paramsSummary).toContain('inputHash');
    expect(invocations[0]?.paramsSummary).not.toContain(secretText);

    const actions = await jobAuditActions(job.id);
    expect(actions).toEqual(expect.arrayContaining(['job.submit', 'job.succeeded']));

    const serializedLogs = JSON.stringify(logs);
    expect(serializedLogs).toContain('job.succeeded');
    expect(serializedLogs).not.toContain(secretText);
    expect(serializedLogs).not.toContain('inputJson');

    // 没有新任务时 tick 不处理任何任务
    const idle = await worker.tick();
    expect(idle.processed).toBe(0);
  });
});

describe('失败、退款、取消与重试', () => {
  it('永久失败只退款一次；终态不可取消，也不能被再次处理', async () => {
    const user = await registerUser(app, { nickname: '失败用户' });
    const job = (
      await submitJob(user, { text: '永久失败用例', delayMs: 0, steps: 1, failure: 'permanent' }).expect(201)
    ).body as JobDto;

    const worker = makeWorker();
    await worker.tick();

    const failed = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(failed).toMatchObject({
      status: 'failed',
      refunded: true,
      attempts: 1,
      errorCode: 'MOCK_PERMANENT_FAILURE',
    });
    expect(failed.errorMessage).toContain('永久失败');
    expect(await balanceOf(user.workspaceId)).toBe(200);
    const ledger = await ledgerOf(user.workspaceId, job.id);
    expect(ledger.map((row) => [row.type, row.amount, row.balanceAfter])).toEqual([
      ['CONSUME', -MOCK_ECHO_COST_CREDITS, 190],
      ['REFUND', MOCK_ECHO_COST_CREDITS, 200],
    ]);
    expect(ledger[1]?.idempotencyKey).toBe(`job:${job.id}:refund`);

    // 终态不可再变更：再次 tick、再次领取、再次取消都不会重复退款
    await worker.tick();
    const again = await queue.claimNext({ leaseTimeoutMs: 1000 });
    expect(again).toBeNull();
    const cancel = await authed(app, user, 'post', `/api/v1/jobs/${job.id}/cancel`).expect(409);
    expect(cancel.body.error.code).toBe('JOB_NOT_CANCELLABLE');
    expect(await ledgerOf(user.workspaceId, job.id)).toHaveLength(2);
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect(await jobAuditActions(job.id)).toEqual(expect.arrayContaining(['job.submit', 'job.failed']));
  });

  it('取消排队中的任务：退款恰好一次、Worker 不再处理；重试创建新任务并重新扣费', async () => {
    const user = await registerUser(app, { nickname: '取消用户' });
    const job = (await submitJob(user, FAST_INPUT).expect(201)).body as JobDto;

    const cancelled = (await authed(app, user, 'post', `/api/v1/jobs/${job.id}/cancel`).expect(200)).body as JobDto;
    expect(cancelled).toMatchObject({ status: 'cancelled', refunded: true, finishedAt: expect.any(String) });
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect((await ledgerOf(user.workspaceId, job.id)).map((row) => row.type)).toEqual(['CONSUME', 'REFUND']);

    // 再次取消：409，不重复退款
    const second = await authed(app, user, 'post', `/api/v1/jobs/${job.id}/cancel`).expect(409);
    expect(second.body.error.code).toBe('JOB_NOT_CANCELLABLE');
    expect(await ledgerOf(user.workspaceId, job.id)).toHaveLength(2);

    const worker = makeWorker();
    expect((await worker.tick()).processed).toBe(0);
    const stillCancelled = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(stillCancelled.status).toBe('cancelled');

    // 重试：新任务（retryOfJobId 指向旧任务），重新计价扣费
    const retryClientId = crypto.randomUUID();
    const retried = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/retry`).send({ clientRequestId: retryClientId }).expect(201)
    ).body as JobDto;
    expect(retried.id).not.toBe(job.id);
    expect(retried).toMatchObject({ status: 'queued', retryOfJobId: job.id, costCredits: MOCK_ECHO_COST_CREDITS, refunded: false });
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);
    expect((await ledgerOf(user.workspaceId, retried.id)).map((row) => row.type)).toEqual(['CONSUME']);

    // 重试请求同样幂等
    const retriedAgain = (
      await authed(app, user, 'post', `/api/v1/jobs/${job.id}/retry`).send({ clientRequestId: retryClientId }).expect(201)
    ).body as JobDto;
    expect(retriedAgain.id).toBe(retried.id);
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);

    // 原子任务保持 cancelled，不会被重试影响
    const oldJob = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(oldJob.status).toBe('cancelled');

    await worker.tick();
    const succeeded = (await authed(app, user, 'get', `/api/v1/jobs/${retried.id}`).expect(200)).body as JobDto;
    expect(succeeded.status).toBe('succeeded');
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);

    // 处理中/已完成的任务不可重试
    const notRetryable = await authed(app, user, 'post', `/api/v1/jobs/${retried.id}/retry`)
      .send({ clientRequestId: crypto.randomUUID() })
      .expect(409);
    expect(notRetryable.body.error.code).toBe('JOB_NOT_RETRYABLE');
    expect(await jobAuditActions(retried.id)).toEqual(expect.arrayContaining(['job.submit', 'job.succeeded']));
  });
});

describe('自动重试与超时恢复', () => {
  it('可重试失败自动重新排队（不重复扣费），之后成功', async () => {
    const user = await registerUser(app, { nickname: '重试用户' });
    const job = (
      await submitJob(user, { text: '自动重试', delayMs: 0, steps: 1, failure: 'retryable', failUntilAttempt: 2 }).expect(201)
    ).body as JobDto;

    const logs: WorkerLog[] = [];
    // 每次 tick 只处理 1 个任务（maxJobsPerTick=1），便于观察每次自动重试后的中间状态
    const worker = makeWorker({ maxJobsPerTick: 1 }, logs);

    await worker.tick();
    let detail = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(detail).toMatchObject({ status: 'queued', attempts: 1, errorCode: 'MOCK_RETRYABLE_FAILURE', refunded: false });
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);

    await worker.tick();
    detail = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(detail).toMatchObject({ status: 'queued', attempts: 2, refunded: false });

    await worker.tick();
    detail = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(detail).toMatchObject({ status: 'succeeded', attempts: 3, progress: 100, errorCode: null, errorMessage: null });
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);
    expect((await ledgerOf(user.workspaceId, job.id)).map((row) => row.type)).toEqual(['CONSUME']);

    const events = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}/events`).expect(200)).body as JobEventsResponse;
    expect(events.items.filter((item) => item.status === 'queued').length).toBe(3);
    expect(events.items.some((item) => item.message?.includes('自动重新排队'))).toBe(true);

    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: job.id }, orderBy: { attempt: 'asc' } });
    expect(invocations.map((row) => [row.attempt, row.status, row.errorCode])).toEqual([
      [1, 'failed', 'MOCK_RETRYABLE_FAILURE'],
      [2, 'failed', 'MOCK_RETRYABLE_FAILURE'],
      [3, 'succeeded', null],
    ]);
    expect(logs.map((entry) => entry.event)).toEqual(expect.arrayContaining(['job.requeued', 'job.succeeded']));
    expect(await jobAuditActions(job.id)).toEqual(expect.arrayContaining(['job.requeued', 'job.succeeded']));
  });

  it('重试次数耗尽后失败并恰好退款一次', async () => {
    const user = await registerUser(app, { nickname: '耗尽用户' });
    const job = (
      await submitJob(user, { text: '总是失败', delayMs: 0, steps: 1, failure: 'retryable', failUntilAttempt: 10 }).expect(201)
    ).body as JobDto;
    const worker = makeWorker({ maxJobsPerTick: 1 });

    await worker.tick();
    await worker.tick();
    let detail = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(detail).toMatchObject({ status: 'queued', attempts: 2, refunded: false });

    await worker.tick();
    detail = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(detail).toMatchObject({
      status: 'failed',
      attempts: 3,
      refunded: true,
      errorCode: 'MOCK_RETRYABLE_FAILURE',
    });
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect((await ledgerOf(user.workspaceId, job.id)).map((row) => row.type)).toEqual(['CONSUME', 'REFUND']);

    // 终态后不再处理、不再退款
    await worker.tick();
    expect((await ledgerOf(user.workspaceId, job.id)).filter((row) => row.type === 'REFUND')).toHaveLength(1);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });

  it('执行中超时会中止处理器，重新排队；重建/心跳过期的运行中任务会被清理', async () => {
    // 1) 处理器执行超时（心跳间隔大于租约，模拟执行被阻塞）：attempt 1 重新排队
    const user = await registerUser(app, { nickname: '超时用户' });
    const job = (await submitJob(user, { text: '超时用例', delayMs: 1000, steps: 5 }).expect(201)).body as JobDto;
    const timeoutWorker = makeWorker({ leaseTimeoutMs: 120, heartbeatIntervalMs: 60_000, maxJobsPerTick: 1 });
    const first = await timeoutWorker.tick();
    expect(first.processed).toBe(1);
    let detail = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(detail).toMatchObject({ status: 'queued', attempts: 1, errorCode: 'JOB_TIMEOUT', refunded: false });
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);

    // 2) 模拟 Worker 崩溃：任务停在 running 且 timeoutAt 已过期（attempt 1）→ 清理后重新排队并在同一 tick 内成功
    await prisma.generationJob.update({
      where: { id: job.id },
      data: { status: 'running', attempts: 1, startedAt: new Date(Date.now() - 60_000), heartbeatAt: new Date(Date.now() - 60_000), timeoutAt: new Date(Date.now() - 1_000) },
    });
    const worker = makeWorker();
    const recoveryTick = await worker.tick();
    expect(recoveryTick.processed).toBe(1);
    detail = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(detail).toMatchObject({ status: 'succeeded', attempts: 2, refunded: false, errorCode: null });
    expect(await balanceOf(user.workspaceId)).toBe(200 - MOCK_ECHO_COST_CREDITS);
    expect((await ledgerOf(user.workspaceId, job.id)).map((row) => row.type)).toEqual(['CONSUME']);
    const events = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}/events`).expect(200)).body as JobEventsResponse;
    expect(events.items.some((item) => item.status === 'queued' && item.message?.includes('超时'))).toBe(true);

    // 3) 最后一次尝试仍超时/崩溃：失败并恰好退款一次
    const user2 = await registerUser(app, { nickname: '崩溃退款用户' });
    const crashJob = (await submitJob(user2, { text: '崩溃用例', delayMs: 0, steps: 1 }).expect(201)).body as JobDto;
    await prisma.generationJob.update({
      where: { id: crashJob.id },
      data: {
        status: 'running',
        attempts: 3,
        startedAt: new Date(Date.now() - 60_000),
        heartbeatAt: new Date(Date.now() - 60_000),
        timeoutAt: new Date(Date.now() - 1_000),
      },
    });
    const cleanWorker = makeWorker();
    const cleanTick = await cleanWorker.tick();
    expect(cleanTick.recovered).toBeGreaterThanOrEqual(1);
    expect(cleanTick.processed).toBe(0);
    const crashed = (await authed(app, user2, 'get', `/api/v1/jobs/${crashJob.id}`).expect(200)).body as JobDto;
    expect(crashed).toMatchObject({ status: 'failed', attempts: 3, refunded: true, errorCode: 'JOB_TIMEOUT' });
    expect(await balanceOf(user2.workspaceId)).toBe(200);
    expect((await ledgerOf(user2.workspaceId, crashJob.id)).map((row) => row.type)).toEqual(['CONSUME', 'REFUND']);

    // 再次清理不会重复退款（模拟多个清理器同时运行）
    const anotherService = new JobService(
      prisma,
      config,
      queue,
      {
        leaseTimeoutMs: 5_000,
        maxAttempts: 3,
        internalToolsEnabled: true,
        maxAssetsPerWorkspace: 3,
      },
      storage,
    );
    const secondRecovery = await anotherService.recoverStaleJobs();
    expect(secondRecovery).toEqual({ requeued: 0, failed: 0, discarded: 0 });
    expect(await balanceOf(user2.workspaceId)).toBe(200);
    expect((await ledgerOf(user2.workspaceId, crashJob.id)).filter((row) => row.type === 'REFUND')).toHaveLength(1);
  });

  it('取消运行中的任务：退款一次，Worker 迟到的结果被丢弃', async () => {
    const user = await registerUser(app, { nickname: '运行中取消用户' });
    const job = (await submitJob(user, { text: '运行中取消', delayMs: 500, steps: 5 }).expect(201)).body as JobDto;
    const logs: WorkerLog[] = [];
    const worker = makeWorker({ heartbeatIntervalMs: 20 }, logs);

    const tickPromise = worker.tick();
    await waitFor(async () => {
      const row = await prisma.generationJob.findUnique({ where: { id: job.id }, select: { status: true } });
      return row?.status === 'running';
    });

    const cancelled = (await authed(app, user, 'post', `/api/v1/jobs/${job.id}/cancel`).expect(200)).body as JobDto;
    expect(cancelled).toMatchObject({ status: 'cancelled', refunded: true });
    expect(await balanceOf(user.workspaceId)).toBe(200);

    await tickPromise;

    const finalJob = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}`).expect(200)).body as JobDto;
    expect(finalJob.status).toBe('cancelled');
    expect(finalJob.refunded).toBe(true);
    const ledger = await ledgerOf(user.workspaceId, job.id);
    expect(ledger.map((row) => row.type)).toEqual(['CONSUME', 'REFUND']);
    expect(await balanceOf(user.workspaceId)).toBe(200);

    const events = (await authed(app, user, 'get', `/api/v1/jobs/${job.id}/events`).expect(200)).body as JobEventsResponse;
    expect(events.items.some((item) => item.status === 'succeeded')).toBe(false);
    expect(events.items[events.items.length - 1]?.status).toBe('cancelled');
    expect(logs.map((entry) => entry.event)).toContain('job.discarded');
    const invocations = await prisma.providerInvocation.findMany({ where: { jobId: job.id } });
    expect(invocations.map((row) => row.status)).toEqual(['cancelled']);
    // 取消后终态不可再变更
    expect((await authed(app, user, 'post', `/api/v1/jobs/${job.id}/cancel`).expect(409)).body.error.code).toBe(
      'JOB_NOT_CANCELLABLE',
    );
  });
});

describe('队列异常与工具开关', () => {
  function makeDirectService(queueImpl: JobQueue, internalToolsEnabled = true): JobService {
    return new JobService(
      prisma,
      config,
      queueImpl,
      {
        leaseTimeoutMs: 5_000,
        maxAttempts: 3,
        internalToolsEnabled,
        maxAssetsPerWorkspace: 3,
      },
      storage,
    );
  }

  it('队列未配置时不创建任务、不扣费（503 QUEUE_NOT_CONFIGURED）', async () => {
    const user = await registerUser(app, { nickname: '队列未配置用户' });
    const unconfigured: JobQueue = {
      name: 'fake-redis',
      isConfigured: () => false,
      missingConfig: () => ['REDIS_URL'],
      enqueue: async () => undefined,
      claimNext: async () => null,
      heartbeat: async (_target: HeartbeatTarget) => false,
    };
    const service = makeDirectService(unconfigured);
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: MOCK_ECHO_TOOL_KEY, input: FAST_INPUT, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'QUEUE_NOT_CONFIGURED', status: 503 });
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await ledgerOf(user.workspaceId)).toHaveLength(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });

  it('入队失败时任务标记失败并自动退回额度一次（503 QUEUE_SUBMIT_FAILED）', async () => {
    const user = await registerUser(app, { nickname: '入队失败用户' });
    const failing: JobQueue = {
      name: 'failing-queue',
      isConfigured: () => true,
      missingConfig: () => [],
      enqueue: async () => {
        throw new Error('redis down');
      },
      claimNext: async () => null,
      heartbeat: async () => false,
    };
    const service = makeDirectService(failing);
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: MOCK_ECHO_TOOL_KEY, input: FAST_INPUT, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'QUEUE_SUBMIT_FAILED', status: 503 });

    const jobs = await prisma.generationJob.findMany({ where: { workspaceId: user.workspaceId } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ status: 'failed', errorCode: 'QUEUE_SUBMIT_FAILED' });
    expect(await balanceOf(user.workspaceId)).toBe(200);
    expect((await ledgerOf(user.workspaceId)).map((row) => row.type)).toEqual(['CONSUME', 'REFUND']);
    expect(await jobAuditActions(jobs[0]!.id)).toEqual(expect.arrayContaining(['job.submit', 'job.failed']));
    // 可读取并看到退款状态
    const dto = await service.get(user.userId, jobs[0]!.id);
    expect(dto).toMatchObject({ status: 'failed', refunded: true, errorCode: 'QUEUE_SUBMIT_FAILED' });
  });

  it('关闭内部测试工具后 mock.echo 不可用（TOOL_NOT_AVAILABLE）', async () => {
    const user = await registerUser(app, { nickname: '工具开关用户' });
    const service = makeDirectService(queue, false);
    await expect(
      service.estimate(user.userId, user.workspaceId, { toolKey: MOCK_ECHO_TOOL_KEY, input: FAST_INPUT }),
    ).rejects.toMatchObject({ code: 'TOOL_NOT_AVAILABLE', status: 400 });
    await expect(
      service.submit(
        user.userId,
        user.workspaceId,
        { toolKey: MOCK_ECHO_TOOL_KEY, input: FAST_INPUT, clientRequestId: crypto.randomUUID() },
        {},
      ),
    ).rejects.toMatchObject({ code: 'TOOL_NOT_AVAILABLE', status: 400 });
    expect(await prisma.generationJob.count({ where: { workspaceId: user.workspaceId } })).toBe(0);
    expect(await balanceOf(user.workspaceId)).toBe(200);
  });
});

describe('任务列表、筛选、分页与权限隔离', () => {
  it('按状态筛选、游标分页与工具过滤；非成员不可读取、取消或重试他人任务', async () => {
    const user = await registerUser(app, { nickname: '列表用户' });
    const worker = makeWorker();

    const succeeded = (await submitJob(user, FAST_INPUT).expect(201)).body as JobDto;
    await worker.tick();
    const cancelled = (await submitJob(user, FAST_INPUT).expect(201)).body as JobDto;
    await authed(app, user, 'post', `/api/v1/jobs/${cancelled.id}/cancel`).expect(200);
    const queued = (await submitJob(user, FAST_INPUT).expect(201)).body as JobDto;

    const all = (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs`).expect(200))
      .body as JobListResponse;
    expect(all.items.map((item) => item.id)).toEqual([queued.id, cancelled.id, succeeded.id]);
    expect(all.items.find((item) => item.id === cancelled.id)?.refunded).toBe(true);
    expect(all.items.find((item) => item.id === succeeded.id)?.refunded).toBe(false);

    const byStatus = async (status: string): Promise<JobListResponse> =>
      (await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?status=${status}`).expect(200))
        .body as JobListResponse;
    expect((await byStatus('succeeded')).items.map((item) => item.id)).toEqual([succeeded.id]);
    expect((await byStatus('cancelled')).items.map((item) => item.id)).toEqual([cancelled.id]);
    expect((await byStatus('failed')).items).toEqual([]);
    expect((await byStatus('active')).items.map((item) => item.id)).toEqual([queued.id]);
    expect((await byStatus('all')).items).toHaveLength(3);

    // 游标分页
    const page1 = (
      await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?limit=2`).expect(200)
    ).body as JobListResponse;
    expect(page1.items.map((item) => item.id)).toEqual([queued.id, cancelled.id]);
    expect(page1.nextCursor).toBe(cancelled.id);
    const page2 = (
      await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?limit=2&cursor=${page1.nextCursor}`).expect(200)
    ).body as JobListResponse;
    expect(page2.items.map((item) => item.id)).toEqual([succeeded.id]);
    expect(page2.nextCursor).toBeNull();

    // 非法筛选与游标
    const badCursor = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?cursor=not-a-uuid`).expect(400);
    expect(badCursor.body.error.code).toBe('VALIDATION_ERROR');
    await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?status=bogus`).expect(400);

    // 工具过滤
    const otherTool = (
      await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs?toolKey=text-to-video`).expect(200)
    ).body as JobListResponse;
    expect(otherTool.items).toEqual([]);

    // 权限隔离：其他用户一律 404
    const outsider = await registerUser(app, { nickname: '外部用户' });
    await authed(app, outsider, 'get', `/api/v1/workspaces/${user.workspaceId}/jobs`).expect(404);
    await authed(app, outsider, 'get', `/api/v1/jobs/${queued.id}`).expect(404);
    await authed(app, outsider, 'get', `/api/v1/jobs/${queued.id}/events`).expect(404);
    await authed(app, outsider, 'post', `/api/v1/jobs/${queued.id}/cancel`).expect(404);
    await authed(app, outsider, 'post', `/api/v1/jobs/${cancelled.id}/retry`)
      .send({ clientRequestId: crypto.randomUUID() })
      .expect(404);
    // 发起人自己的任务未受影响
    const stillQueued = (await authed(app, user, 'get', `/api/v1/jobs/${queued.id}`).expect(200)).body as JobDto;
    expect(stillQueued.status).toBe('queued');
    // 收尾：清理排队任务，避免影响其他用例
    await authed(app, user, 'post', `/api/v1/jobs/${queued.id}/cancel`).expect(200);
  });
});
