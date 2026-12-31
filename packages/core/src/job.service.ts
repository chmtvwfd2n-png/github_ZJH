import { createHash, randomUUID } from 'node:crypto';

import {
  ERROR_CODES,
  isTerminalJobStatus,
  type AssetKind,
  type EngineMode,
  type JobCreateInput,
  type JobDetailDto,
  type JobDto,
  type JobEstimateInput,
  type JobEstimateResponse,
  type JobEventDto,
  type JobEventsResponse,
  type JobListQuery,
  type JobListResponse,
  type JobResultDto,
  type JobResultSaveInput,
  type JobResultSaveResponse,
  type JobResultTarget,
  type JobStatus,
} from '@mfaa/contracts';
import type { GenerationJob, GenerationResult, JobEvent, Prisma, PrismaClient } from '@mfaa/db';

import { requireWorkspaceMembership } from './access';
import { assertWorkspaceAssetCapacity } from './asset-capacity';
import { writeAudit } from './audit';
import type { CoreConfig, RequestContext } from './config';
import { AppError, errors } from './errors';
import type { JobResultArtifact } from './job.handler';
import { JOB_ERROR_CODES } from './job.errors';
import type { ClaimedJob, JobQueue } from './queue.port';
import { toAuditContext } from './security';
import type { StorageProvider } from './storage.port';
import { createGenerationToolRegistry } from './tool.catalog';
import type { GenerationTool, ToolRegistry } from './tool.registry';

export interface JobServiceOptions {
  leaseTimeoutMs: number;
  maxAttempts: number;
  internalToolsEnabled: boolean;
  /** 保存结果到素材库时使用的数量上限（与素材上传共用同一配额校验） */
  maxAssetsPerWorkspace: number;
  /** 结果签名 URL 有效期（秒）；默认与素材一致取 SIGNED_URL_TTL_SECONDS */
  resultUrlTtlSeconds?: number;
  /** 覆盖引擎模式（默认取 CoreConfig.engineMode）；测试可显式指定 */
  engineMode?: EngineMode;
}

export type JobFailureSource = 'handler' | 'timeout' | 'queue';

export interface JobFailureInput {
  code: string;
  /** 展示给用户的可理解原因（写入 GenerationJob.errorMessage，最长 300 字符） */
  message: string;
  retryable: boolean;
  source: JobFailureSource;
}

export interface RecoverStaleResult {
  requeued: number;
  failed: number;
  discarded: number;
}

function isPrismaError(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}

/**
 * 瞬时事务冲突（SQLite 单写者争用、PG 序列化冲突/死锁、连接池获取超时）可安全重试：
 * 事务已整体回滚，重试时会重新读取余额并再次做条件扣减。
 */
function isTransientTransactionError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = 'code' in error ? (error as { code?: unknown }).code : undefined;
  if (code === 'P2028' || code === 'P2034' || code === 'P1008' || code === 'P1017') {
    return true;
  }
  const message = error instanceof Error ? error.message : '';
  return /SQLITE_BUSY|database is locked|Transaction already closed|Unable to start a transaction|deadlock|could not serialize/i.test(
    message,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseJson(value: string | null): unknown {
  if (value === null) {
    return null;
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function normalizeJobStatus(value: string): JobStatus {
  switch (value) {
    case 'queued':
    case 'running':
    case 'succeeded':
    case 'failed':
    case 'cancelled':
      return value;
    default:
      return 'failed';
  }
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(99, Math.round(value)));
}

/** 结果产物对应的大类（素材/作品 kind）：视频结果保存为 VIDEO 素材与 VIDEO 作品，其余按图片处理 */
function assetKindForResult(resultType: string, mimeType: string): AssetKind {
  if (resultType === 'VIDEO' || mimeType.startsWith('video/')) {
    return 'VIDEO';
  }
  if (resultType === 'AUDIO' || mimeType.startsWith('audio/')) {
    return 'AUDIO';
  }
  return 'IMAGE';
}

function extensionForMime(mimeType: string): string {
  switch (mimeType) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
      return 'jpg';
    case 'video/mp4':
      return 'mp4';
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/wav':
      return 'wav';
    default:
      return 'bin';
  }
}

const CONSUME_KEY = (jobId: string): string => `job:${jobId}:consume`;
const REFUND_KEY = (jobId: string): string => `job:${jobId}:refund`;

let lastJobEventMs = 0;
let lastJobEventSeq = 0;

/**
 * 可按创建顺序排序的 JobEvent id：时间前缀（毫秒十六进制）+ 同毫秒递增序号 + 随机后缀。
 * 事件按 `createdAt asc, id asc` 读取，而 SQLite 的 createdAt 只有毫秒精度；同一毫秒内写入的多条事件
 * （如 Worker 连续上报的 45% / 90% 进度事件）原先按随机 uuid 排序顺序不定，改用单调 id 保证顺序稳定。
 * 保持 12+6 位定长，字典序即时间/序号顺序；时钟回拨时仍递增序号。
 */
function nextJobEventId(): string {
  const now = Date.now();
  if (now > lastJobEventMs) {
    lastJobEventMs = now;
    lastJobEventSeq = 0;
  } else {
    lastJobEventSeq += 1;
  }
  const time = lastJobEventMs.toString(16).padStart(12, '0');
  const seq = lastJobEventSeq.toString(16).padStart(6, '0');
  return `${time}-${seq}-${randomUUID().slice(0, 8)}`;
}

/**
 * 任务与额度流水内核：
 * - 提交：校验成员/工具/输入 → 服务端计价 → 条件扣减 + CONSUME 流水 + 创建任务 + 首次事件 + 审计，全部在一个事务内；
 *   `clientRequestId` 幂等：重复请求返回已有任务，不重复扣费；同键不同请求返回 409 IDEMPOTENCY_CONFLICT。
 * - 取消：queued/running → cancelled 与 REFUND 流水在同一事务完成；与完成竞争时以带条件的更新结果为准，失败方返回 409。
 * - 失败：可重试错误在尝试次数未耗尽时重新排队（不重复扣费）；耗尽/永久错误/超时 → failed + 恰好一次退款。
 * - 超时恢复：recoverStaleJobs 将 timeoutAt 已过的 running 任务按重试规则重新排队或失败退款。
 * - 所有终态迁移都带 `status` 与 `attempts` 条件，迟到的 Worker 结果会被丢弃；退款流水使用唯一幂等键 `job:{id}:refund` 兜底。
 */
export class JobService {
  private readonly registry: ToolRegistry;
  /** 进程内写事务队列：串行化本实例的事务，缓解 SQLite 单写者争用；跨进程/多实例的正确性仍由数据库约束保证 */
  private txChain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: CoreConfig,
    private readonly queue: JobQueue,
    private readonly options: JobServiceOptions,
    private readonly storage: StorageProvider,
  ) {
    this.registry = createGenerationToolRegistry({
      internalToolsEnabled: options.internalToolsEnabled,
      engineMode: options.engineMode ?? config.engineMode,
    });
  }

  get tools(): ToolRegistry {
    return this.registry;
  }

  private assertQueueReady(): void {
    if (!this.queue.isConfigured()) {
      const missing = this.queue.missingConfig();
      throw new AppError(
        ERROR_CODES.QUEUE_NOT_CONFIGURED,
        503,
        `任务队列尚未配置${missing.length > 0 ? `（缺少：${missing.join('、')}）` : ''}；本地/演示请使用 QUEUE_DRIVER=db`,
      );
    }
  }

  /**
   * 写事务：进程内串行执行 + 瞬时冲突重试（仅重试可安全重放的事务性错误）。
   * 每次事务都很短（若干条索引写入），串行化损失可忽略；并发下的额度安全由事务内条件扣减与唯一约束保证。
   */
  private runTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const execute = async (): Promise<T> => {
      const maxAttempts = 3;
      let lastError: unknown;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          return await this.prisma.$transaction(fn);
        } catch (error) {
          if (!isTransientTransactionError(error) || attempt === maxAttempts) {
            throw error;
          }
          lastError = error;
          await sleep(50 * attempt + Math.floor(Math.random() * 50));
        }
      }
      throw lastError;
    };
    const run = this.txChain.then(execute, execute);
    this.txChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async parseToolInput(
    tool: GenerationTool,
    input: unknown,
    workspaceId: string,
    userId: string,
  ): Promise<{ value: unknown; json: string }> {
    const parsed = tool.inputSchema.safeParse(input);
    if (!parsed.success) {
      throw new AppError(
        ERROR_CODES.VALIDATION_ERROR,
        400,
        '请求参数不合法',
        parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      );
    }
    if (tool.validateInput) {
      await tool.validateInput(parsed.data, { db: this.prisma, workspaceId, userId });
    }
    return { value: parsed.data, json: JSON.stringify(parsed.data) };
  }

  private async loadResults(jobIds: readonly string[]): Promise<Map<string, GenerationResult[]>> {
    const map = new Map<string, GenerationResult[]>();
    if (jobIds.length === 0) {
      return map;
    }
    const rows = await this.prisma.generationResult.findMany({
      where: { jobId: { in: [...jobIds] } },
      orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }],
    });
    for (const row of rows) {
      const list = map.get(row.jobId) ?? [];
      list.push(row);
      map.set(row.jobId, list);
    }
    return map;
  }

  private async toResultDto(job: GenerationJob, result: GenerationResult): Promise<JobResultDto> {
    const ttlSeconds = this.options.resultUrlTtlSeconds ?? 900;
    const tool = this.registry.get(job.toolKey);
    const baseName = `${tool?.displayName ?? '生成结果'}-${job.id.slice(0, 8)}-${result.sortIndex + 1}`;
    const downloadName = `${baseName}.${extensionForMime(result.mimeType)}`;
    const [content, thumbnail, download] = await Promise.all([
      this.storage.createSignedUrl({
        key: result.storageKey,
        mimeType: result.mimeType,
        ttlSeconds,
        disposition: 'inline',
      }),
      result.thumbnailKey
        ? this.storage.createSignedUrl({
            key: result.thumbnailKey,
            mimeType: 'image/webp',
            ttlSeconds,
            disposition: 'inline',
          })
        : Promise.resolve(null),
      this.storage.createSignedUrl({
        key: result.storageKey,
        mimeType: result.mimeType,
        ttlSeconds,
        disposition: 'attachment',
        filename: downloadName,
      }),
    ]);
    return {
      id: result.id,
      sortIndex: result.sortIndex,
      resultType: result.resultType,
      mimeType: result.mimeType,
      width: result.width,
      height: result.height,
      durationMs: result.durationMs,
      textContent: result.textContent,
      isDemo: result.isDemo,
      savedAssetId: result.savedAssetId,
      savedWorkId: result.savedWorkId,
      meta: parseJson(result.metaJson),
      urls: { content, thumbnail, download },
      createdAt: result.createdAt.toISOString(),
    };
  }

  private async toDto(job: GenerationJob, refunded: boolean, results: readonly GenerationResult[]): Promise<JobDto> {
    const tool = this.registry.get(job.toolKey);
    let inputSummary: Record<string, unknown> | null = null;
    if (tool) {
      try {
        const parsed = tool.inputSchema.safeParse(JSON.parse(job.inputJson));
        if (parsed.success) {
          inputSummary = tool.summarizeInput(parsed.data);
        }
      } catch {
        inputSummary = null;
      }
    }
    const status = normalizeJobStatus(job.status);
    const resultDtos = await Promise.all(results.map((result) => this.toResultDto(job, result)));
    return {
      id: job.id,
      workspaceId: job.workspaceId,
      toolKey: job.toolKey,
      toolName: tool?.displayName ?? job.toolKey,
      status,
      progress: status === 'succeeded' ? 100 : Math.max(0, Math.min(100, job.progress)),
      isDemo: job.isDemo,
      providerMode: job.providerMode === 'REAL' ? 'REAL' : 'MOCK',
      costCredits: job.costCredits,
      refunded,
      attempts: job.attempts,
      maxAttempts: job.maxAttempts,
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
      retryOfJobId: job.retryOfJobId,
      inputSummary,
      results: resultDtos,
      createdAt: job.createdAt.toISOString(),
      startedAt: job.startedAt ? job.startedAt.toISOString() : null,
      finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null,
      updatedAt: job.updatedAt.toISOString(),
    };
  }

  private async toDtoWithResults(job: GenerationJob, refunded?: boolean): Promise<JobDto> {
    const results = await this.prisma.generationResult.findMany({
      where: { jobId: job.id },
      orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }],
    });
    const isRefunded = refunded ?? (await this.isJobRefunded(job));
    return this.toDto(job, isRefunded, results);
  }

  private async findJobForUser(userId: string, jobId: string): Promise<GenerationJob> {
    const job = await this.prisma.generationJob.findFirst({
      where: {
        id: jobId,
        workspace: { deletedAt: null, memberships: { some: { userId } } },
      },
    });
    if (!job) {
      throw errors.notFound('任务不存在');
    }
    return job;
  }

  private async refundedJobIds(workspaceId: string, jobIds: readonly string[]): Promise<Set<string>> {
    if (jobIds.length === 0) {
      return new Set();
    }
    const rows = await this.prisma.creditLedger.findMany({
      where: { workspaceId, type: 'REFUND', jobId: { in: [...jobIds] } },
      select: { jobId: true },
    });
    return new Set(rows.map((row) => row.jobId).filter((id): id is string => id !== null));
  }

  private async isJobRefunded(job: GenerationJob): Promise<boolean> {
    const count = await this.prisma.creditLedger.count({
      where: { workspaceId: job.workspaceId, jobId: job.id, type: 'REFUND' },
    });
    return count > 0;
  }

  // ---------------------------------------------------------------------------
  // 面向 API 的用例
  // ---------------------------------------------------------------------------

  /** 预计消耗与当前余额：只读计算，不创建任务、不扣费。 */
  async estimate(userId: string, workspaceId: string, input: JobEstimateInput): Promise<JobEstimateResponse> {
    const membership = await requireWorkspaceMembership(this.prisma, userId, workspaceId);
    const tool = this.registry.requireAvailable(input.toolKey);
    const parsed = await this.parseToolInput(tool, input.input, workspaceId, userId);
    const costCredits = tool.estimateCost(parsed.value);
    const availableCredits = membership.workspace.creditAccount?.available ?? 0;
    return {
      toolKey: tool.key,
      toolName: tool.displayName,
      costCredits,
      availableCredits,
      sufficient: availableCredits >= costCredits,
      isDemo: tool.isDemo,
    };
  }

  async submit(userId: string, workspaceId: string, input: JobCreateInput, ctx: RequestContext): Promise<JobDto> {
    await requireWorkspaceMembership(this.prisma, userId, workspaceId);
    this.assertQueueReady();
    const tool = this.registry.requireAvailable(input.toolKey);
    const parsed = await this.parseToolInput(tool, input.input, workspaceId, userId);
    const retryOfJobId = input.retryOfJobId ?? null;
    if (retryOfJobId) {
      const source = await this.prisma.generationJob.findFirst({
        where: { id: retryOfJobId, workspaceId },
        select: { id: true, status: true },
      });
      if (!source) {
        throw errors.notFound('原任务不存在，无法重试或重新生成');
      }
      if (!isTerminalJobStatus(source.status)) {
        throw new AppError(ERROR_CODES.JOB_NOT_RETRYABLE, 409, '原任务尚未结束，无法重试或重新生成');
      }
    }

    // 幂等：同一 clientRequestId 已存在时直接返回已有任务（不再次扣费）
    const existing = await this.prisma.generationJob.findUnique({
      where: { workspaceId_clientRequestId: { workspaceId, clientRequestId: input.clientRequestId } },
    });
    if (existing) {
      return this.resolveIdempotentExisting(existing, tool.key, parsed.json, retryOfJobId);
    }

    const costCredits = tool.estimateCost(parsed.value);
    const jobId = randomUUID();
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const inputSummary = tool.summarizeInput(parsed.value);
    // 授权确认（如数字人口播）：与任务创建、扣费在同一事务内写入只追加的 ConsentRecord
    const consent = tool.consent?.(parsed.value) ?? null;

    try {
      await this.runTransaction(async (tx) => {
        const account = await tx.creditAccount.findUnique({ where: { workspaceId } });
        if (!account) {
          throw errors.notFound('工作空间不存在');
        }
        if (costCredits > 0) {
          if (account.available < costCredits) {
            throw this.insufficientCreditsError(costCredits, account.available);
          }
          // 条件扣减：只有 available >= cost 时才扣减，数据库层保证并发下不会出现负余额
          const decremented = await tx.creditAccount.updateMany({
            where: { workspaceId, available: { gte: costCredits } },
            data: { available: { decrement: costCredits } },
          });
          if (decremented.count === 0) {
            const latest = await tx.creditAccount.findUnique({ where: { workspaceId }, select: { available: true } });
            throw this.insufficientCreditsError(costCredits, latest?.available ?? 0);
          }
        }
        const after = await tx.creditAccount.findUniqueOrThrow({
          where: { workspaceId },
          select: { available: true },
        });

        await tx.generationJob.create({
          data: {
            id: jobId,
            workspaceId,
            userId,
            toolKey: tool.key,
            providerKey: tool.providerKey,
            modelKey: null,
            providerMode: tool.providerMode,
            status: 'queued',
            progress: 0,
            inputJson: parsed.json,
            clientRequestId: input.clientRequestId,
            costCredits,
            attempts: 0,
            maxAttempts: this.options.maxAttempts,
            retryOfJobId,
            moderationStatus: 'NOT_REQUIRED',
            isDemo: tool.isDemo,
          },
        });

        if (consent) {
          await tx.consentRecord.create({
            data: {
              workspaceId,
              userId,
              jobId,
              type: consent.type,
              documentVersion: consent.documentVersion,
              documentHash: consent.documentHash,
              statement: consent.statement,
            },
          });
        }

        if (costCredits > 0) {
          await tx.creditLedger.create({
            data: {
              workspaceId,
              userId,
              type: 'CONSUME',
              amount: -costCredits,
              balanceAfter: after.available,
              jobId,
              idempotencyKey: CONSUME_KEY(jobId),
              note: retryOfJobId ? '重试任务消耗' : `${tool.displayName}消耗`,
            },
          });
        }

        await tx.jobEvent.create({
          data: {
            id: nextJobEventId(),
            jobId,
            status: 'queued',
            progress: 0,
            message: tool.isDemo ? '任务已提交（模拟任务，不代表真实生成），等待处理' : '任务已提交，等待处理',
            metaJson: JSON.stringify({ costCredits, demo: tool.isDemo }),
          },
        });

        await writeAudit(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'job.submit',
          resourceType: 'job',
          resourceId: jobId,
          requestId: audit.requestId,
          ipHash: audit.ipHash,
          meta: {
            toolKey: tool.key,
            providerKey: tool.providerKey,
            providerMode: tool.providerMode,
            costCredits,
            isDemo: tool.isDemo,
            retryOf: retryOfJobId,
            inputSummary,
            ...(consent
              ? { consent: { type: consent.type, documentVersion: consent.documentVersion, documentHash: consent.documentHash } }
              : {}),
          },
        });
      });
    } catch (error) {
      if (isPrismaError(error, 'P2002')) {
        const duplicate = await this.prisma.generationJob.findUnique({
          where: { workspaceId_clientRequestId: { workspaceId, clientRequestId: input.clientRequestId } },
        });
        if (duplicate) {
          return this.resolveIdempotentExisting(duplicate, tool.key, parsed.json, retryOfJobId);
        }
      }
      throw error;
    }

    try {
      await this.queue.enqueue({ jobId, workspaceId });
    } catch {
      await this.failQueuedJobForEnqueueError(jobId);
      throw new AppError(ERROR_CODES.QUEUE_SUBMIT_FAILED, 503, '任务入队失败，已自动退回额度，请稍后重试');
    }

    const created = await this.prisma.generationJob.findUniqueOrThrow({ where: { id: jobId } });
    return this.toDtoWithResults(created, false);
  }

  private insufficientCreditsError(costCredits: number, availableCredits: number): AppError {
    return new AppError(
      ERROR_CODES.INSUFFICIENT_CREDITS,
      402,
      `额度不足：本次需要 ${costCredits} 点，当前可用 ${Math.max(0, availableCredits)} 点`,
    );
  }

  private async resolveIdempotentExisting(
    existing: GenerationJob,
    toolKey: string,
    normalizedJson: string,
    retryOfJobId: string | null,
  ): Promise<JobDto> {
    const sameRequest =
      existing.toolKey === toolKey &&
      existing.inputJson === normalizedJson &&
      (existing.retryOfJobId ?? null) === retryOfJobId;
    if (!sameRequest) {
      throw new AppError(
        ERROR_CODES.IDEMPOTENCY_CONFLICT,
        409,
        '重复的 clientRequestId 已用于另一项不同的请求，请使用新的 clientRequestId',
      );
    }
    return this.toDtoWithResults(existing);
  }

  async retry(userId: string, jobId: string, clientRequestId: string, ctx: RequestContext): Promise<JobDto> {
    const source = await this.findJobForUser(userId, jobId);
    if (source.status !== 'failed' && source.status !== 'cancelled') {
      throw new AppError(ERROR_CODES.JOB_NOT_RETRYABLE, 409, '只有失败或已取消的任务可以重试');
    }
    const input: JobCreateInput = {
      toolKey: source.toolKey,
      input: parseJson(source.inputJson) ?? {},
      clientRequestId,
      retryOfJobId: source.id,
    };
    return this.submit(userId, source.workspaceId, input, ctx);
  }

  async cancel(userId: string, jobId: string, ctx: RequestContext): Promise<JobDto> {
    const job = await this.findJobForUser(userId, jobId);
    if (isTerminalJobStatus(job.status)) {
      throw new AppError(ERROR_CODES.JOB_NOT_CANCELLABLE, 409, '任务已结束，无法取消');
    }
    const now = new Date();
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const changed = await this.runTransaction(async (tx) => {
      const updated = await tx.generationJob.updateMany({
        where: { id: job.id, status: { in: ['queued', 'running'] } },
        data: { status: 'cancelled', cancelRequestedAt: now, finishedAt: now, heartbeatAt: null, timeoutAt: null },
      });
      if (updated.count === 0) {
        return false;
      }
      const refunded = await this.refundInTx(tx, job, '任务取消，额度已退回');
      await tx.jobEvent.create({
        data: {
          id: nextJobEventId(),
          jobId: job.id,
          status: 'cancelled',
          progress: null,
          message: refunded ? '任务已取消，额度已退回' : '任务已取消',
          metaJson: JSON.stringify({ refunded, costCredits: job.costCredits }),
        },
      });
      await writeAudit(tx, {
        workspaceId: job.workspaceId,
        actorUserId: userId,
        action: 'job.cancel',
        resourceType: 'job',
        resourceId: job.id,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { toolKey: job.toolKey, previousStatus: job.status, refunded, costCredits: job.costCredits },
      });
      return true;
    });
    if (!changed) {
      throw new AppError(ERROR_CODES.JOB_NOT_CANCELLABLE, 409, '任务状态已变化，无法取消，请刷新后重试');
    }
    const latest = await this.prisma.generationJob.findUniqueOrThrow({ where: { id: job.id } });
    return this.toDtoWithResults(latest, await this.isJobRefunded(latest));
  }

  async get(userId: string, jobId: string): Promise<JobDetailDto> {
    const job = await this.findJobForUser(userId, jobId);
    const dto = await this.toDtoWithResults(job);
    // 详情仅对任务所属工作空间成员可见：返回原始输入，用于“复制提示词”与“重新生成”
    return { ...dto, input: parseJson(job.inputJson) };
  }

  async listEvents(userId: string, jobId: string): Promise<JobEventsResponse> {
    const job = await this.findJobForUser(userId, jobId);
    const rows = await this.prisma.jobEvent.findMany({
      where: { jobId: job.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return { items: rows.map((row) => this.toEventDto(row)) };
  }

  private toEventDto(row: JobEvent): JobEventDto {
    return {
      id: row.id,
      status: row.status,
      progress: row.progress,
      message: row.message,
      meta: parseJson(row.metaJson),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(userId: string, workspaceId: string, query: JobListQuery): Promise<JobListResponse> {
    await requireWorkspaceMembership(this.prisma, userId, workspaceId);

    if (query.cursor) {
      const cursorJob = await this.prisma.generationJob.findFirst({
        where: { id: query.cursor, workspaceId },
        select: { id: true },
      });
      if (!cursorJob) {
        throw errors.validation('分页游标无效');
      }
    }

    const where: Prisma.GenerationJobWhereInput = { workspaceId };
    if (query.status === 'active') {
      where.status = { in: ['queued', 'running'] };
    } else if (query.status !== 'all') {
      where.status = query.status;
    }
    if (query.toolKey) {
      where.toolKey = query.toolKey;
    }

    const rows = await this.prisma.generationJob.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    const last = page[page.length - 1];
    const refunded = await this.refundedJobIds(
      workspaceId,
      page.map((row) => row.id),
    );
    const resultsByJob = await this.loadResults(page.map((row) => row.id));
    const items = await Promise.all(
      page.map((row) => this.toDto(row, refunded.has(row.id), resultsByJob.get(row.id) ?? [])),
    );

    return {
      items,
      nextCursor: hasMore && last ? last.id : null,
    };
  }

  /**
   * 保存任务结果到素材库和/或作品库（幂等）：
   * - ASSET：把结果文件复制到独立存储键并创建/恢复 source=GENERATION 的素材（受数量上限与空间配额约束）
   * - WORK：确保素材存在后保存到作品（同一任务的结果归入同一个作品），WorkItem 关联素材；首次保存设置封面
   * - 保存到作品会自动同时保存素材（WorkItem 必须引用素材）；重复保存返回已有的 assetId / workId
   */
  async saveResult(
    userId: string,
    jobId: string,
    resultId: string,
    input: JobResultSaveInput,
    ctx: RequestContext,
  ): Promise<JobResultSaveResponse> {
    this.assertStorageReady();
    const job = await this.findJobForUser(userId, jobId);
    const result = await this.prisma.generationResult.findFirst({ where: { id: resultId, jobId: job.id } });
    if (!result) {
      throw errors.notFound('结果不存在');
    }
    if (job.status !== 'succeeded') {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, '任务尚未成功完成，无法保存结果');
    }

    const targets = new Set<JobResultTarget>(input.targets);
    const wantWork = targets.has('WORK');
    const wantAsset = targets.has('ASSET') || wantWork;
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const tool = this.registry.get(job.toolKey);
    const toolName = tool?.displayName ?? '生成结果';
    const now = new Date();

    const parsedInput = parseJson(job.inputJson) as { prompt?: unknown; script?: unknown } | null;
    const prompt = typeof parsedInput?.prompt === 'string' ? parsedInput.prompt.trim() : '';
    // 数字人口播的输入字段是 script（口播文案），同样用于生成作品标题，不额外暴露原文
    const script = typeof parsedInput?.script === 'string' ? parsedInput.script.trim() : '';
    const titleSource = prompt || script;
    const titleChars = Array.from(titleSource);
    const workTitle = titleSource
      ? `${toolName}：${titleChars.slice(0, 18).join('')}${titleChars.length > 18 ? '…' : ''}`
      : `${toolName}作品`;
    const resultKind = assetKindForResult(result.resultType, result.mimeType);
    const ext = extensionForMime(result.mimeType);
    const assetName = `${toolName}-${job.id.slice(0, 8)}-${result.sortIndex + 1}.${ext}`;

    const existingAsset = wantAsset
      ? await this.prisma.asset.findUnique({ where: { sourceResultId: result.id } })
      : null;
    const assetId = wantAsset ? (existingAsset?.id ?? randomUUID()) : null;
    const needAssetWrite = Boolean(wantAsset && (!existingAsset || existingAsset.deletedAt !== null));

    let bytes: Buffer | null = null;
    let thumbBytes: Buffer | null = null;
    let newStorageKey: string | null = null;
    let newThumbnailKey: string | null = null;
    if (needAssetWrite) {
      bytes = await this.storage.getBuffer(result.storageKey);
      thumbBytes = result.thumbnailKey ? await this.storage.getBuffer(result.thumbnailKey) : null;
      const year = now.getUTCFullYear();
      const month = String(now.getUTCMonth() + 1).padStart(2, '0');
      const baseKey = `workspaces/${job.workspaceId}/assets/${year}/${month}/${assetId}`;
      newStorageKey = `${baseKey}/original.${ext}`;
      newThumbnailKey = thumbBytes ? `${baseKey}/thumbnail.webp` : null;
      await this.storage.putBuffer(newStorageKey, bytes, result.mimeType);
      if (newThumbnailKey && thumbBytes) {
        await this.storage.putBuffer(newThumbnailKey, thumbBytes, 'image/webp');
      }
    }

    try {
      const saved = await this.runTransaction(async (tx) => {
        let savedAssetId: string | null = assetId;
        let savedWorkId: string | null = null;

        if (wantAsset && assetId) {
          if (!existingAsset || existingAsset.deletedAt !== null) {
            await assertWorkspaceAssetCapacity(tx, job.workspaceId, bytes?.length ?? 0, {
              maxAssetsPerWorkspace: this.options.maxAssetsPerWorkspace,
            });
            if (existingAsset) {
              await tx.asset.update({
                where: { id: assetId },
                data: {
                  deletedAt: null,
                  kind: resultKind,
                  originalName: assetName,
                  mimeType: result.mimeType,
                  sizeBytes: bytes?.length ?? 0,
                  storageKey: newStorageKey ?? '',
                  thumbnailKey: newThumbnailKey,
                  width: result.width,
                  height: result.height,
                  durationMs: result.durationMs,
                },
              });
            } else {
              await tx.asset.create({
                data: {
                  id: assetId,
                  workspaceId: job.workspaceId,
                  uploaderId: userId,
                  kind: resultKind,
                  originalName: assetName,
                  mimeType: result.mimeType,
                  sizeBytes: bytes?.length ?? 0,
                  storageKey: newStorageKey ?? '',
                  thumbnailKey: newThumbnailKey,
                  width: result.width,
                  height: result.height,
                  durationMs: result.durationMs,
                  category: 'GENERAL',
                  source: 'GENERATION',
                  sourceResultId: result.id,
                },
              });
            }
          }

          if (wantWork) {
            const sibling = await tx.generationResult.findFirst({
              where: { jobId: job.id, savedWorkId: { not: null }, NOT: { id: result.id } },
              select: { savedWorkId: true },
            });
            const candidateWorkId = result.savedWorkId ?? sibling?.savedWorkId ?? null;
            let work = candidateWorkId
              ? await tx.work.findFirst({ where: { id: candidateWorkId, workspaceId: job.workspaceId, deletedAt: null } })
              : null;
            if (!work) {
              work = await tx.work.create({
                data: {
                  workspaceId: job.workspaceId,
                  createdById: userId,
                  title: workTitle,
                  kind: resultKind,
                  coverAssetId: assetId,
                  sourceJobId: job.id,
                  visibility: 'PRIVATE',
                },
              });
            }
            await tx.workItem.upsert({
              where: { workId_assetId: { workId: work.id, assetId } },
              create: { workId: work.id, assetId, sortIndex: result.sortIndex, role: 'RESULT' },
              update: {},
            });
            if (!work.coverAssetId) {
              await tx.work.update({ where: { id: work.id }, data: { coverAssetId: assetId } });
            }
            savedWorkId = work.id;
          }

          await tx.generationResult.update({
            where: { id: result.id },
            data: {
              savedAssetId,
              ...(savedWorkId ? { savedWorkId } : {}),
            },
          });

          await writeAudit(tx, {
            workspaceId: job.workspaceId,
            actorUserId: userId,
            action: 'job.result_save',
            resourceType: 'job',
            resourceId: job.id,
            requestId: audit.requestId,
            ipHash: audit.ipHash,
            meta: { jobId: job.id, resultId: result.id, targets: [...targets], assetId: savedAssetId, workId: savedWorkId },
          });
        }
        if (!savedAssetId && result.savedAssetId) {
          savedAssetId = result.savedAssetId;
        }
        if (!savedWorkId && result.savedWorkId) {
          savedWorkId = result.savedWorkId;
        }
        return { savedAssetId, savedWorkId };
      });

      return { resultId: result.id, savedAssetId: saved.savedAssetId, savedWorkId: saved.savedWorkId };
    } catch (error) {
      // 事务失败时清理本次新写入的文件，避免产生孤儿文件
      if (newStorageKey) {
        await this.storage.delete(newStorageKey).catch(() => undefined);
      }
      if (newThumbnailKey) {
        await this.storage.delete(newThumbnailKey).catch(() => undefined);
      }
      throw error;
    }
  }

  private assertStorageReady(): void {
    if (!this.storage.isConfigured()) {
      const missing = this.storage.missingConfig();
      throw new AppError(
        ERROR_CODES.STORAGE_NOT_CONFIGURED,
        503,
        `存储服务尚未配置${missing.length > 0 ? `（缺少：${missing.join('、')}）` : ''}，请联系管理员`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 额度退款（事务内）
  // ---------------------------------------------------------------------------

  /** 在调用方事务内退回全部费用；幂等键 `job:{id}:refund` 保证同一任务只退一次。 */
  private async refundInTx(
    tx: Prisma.TransactionClient,
    job: Pick<GenerationJob, 'id' | 'workspaceId' | 'userId' | 'costCredits'>,
    note: string,
  ): Promise<boolean> {
    if (job.costCredits <= 0) {
      return false;
    }
    const key = REFUND_KEY(job.id);
    const existing = await tx.creditLedger.findUnique({
      where: { workspaceId_idempotencyKey: { workspaceId: job.workspaceId, idempotencyKey: key } },
      select: { id: true },
    });
    if (existing) {
      return false;
    }
    const account = await tx.creditAccount.update({
      where: { workspaceId: job.workspaceId },
      data: { available: { increment: job.costCredits } },
    });
    await tx.creditLedger.create({
      data: {
        workspaceId: job.workspaceId,
        userId: job.userId,
        type: 'REFUND',
        amount: job.costCredits,
        balanceAfter: account.available,
        jobId: job.id,
        idempotencyKey: key,
        note,
      },
    });
    return true;
  }

  private async failQueuedJobForEnqueueError(jobId: string): Promise<void> {
    const now = new Date();
    try {
      await this.runTransaction(async (tx) => {
        const job = await tx.generationJob.findUnique({ where: { id: jobId } });
        if (!job || job.status !== 'queued') {
          return;
        }
        const updated = await tx.generationJob.updateMany({
          where: { id: jobId, status: 'queued' },
          data: {
            status: 'failed',
            finishedAt: now,
            errorCode: ERROR_CODES.QUEUE_SUBMIT_FAILED,
            errorMessage: '任务入队失败，额度已自动退回',
          },
        });
        if (updated.count === 0) {
          return;
        }
        const refunded = await this.refundInTx(tx, job, '任务入队失败，额度已退回');
        await tx.jobEvent.create({
          data: {
            id: nextJobEventId(),
            jobId,
            status: 'failed',
            progress: 0,
            message: refunded ? '任务入队失败，额度已退回' : '任务入队失败',
            metaJson: JSON.stringify({ code: ERROR_CODES.QUEUE_SUBMIT_FAILED, refunded }),
          },
        });
        await writeAudit(tx, {
          workspaceId: job.workspaceId,
          actorUserId: job.userId,
          actorType: 'SYSTEM',
          action: 'job.failed',
          resourceType: 'job',
          resourceId: jobId,
          meta: { toolKey: job.toolKey, errorCode: ERROR_CODES.QUEUE_SUBMIT_FAILED, refunded, attempts: job.attempts },
        });
      });
    } catch {
      // 补偿失败时任务仍为 queued，可由恢复逻辑或人工处理
    }
  }

  // ---------------------------------------------------------------------------
  // Worker 侧状态迁移（带 status + attempts 条件，迟到执行者会被丢弃）
  // ---------------------------------------------------------------------------

  private toClaimed(row: GenerationJob): ClaimedJob {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      userId: row.userId,
      toolKey: row.toolKey,
      providerKey: row.providerKey,
      modelKey: row.modelKey,
      providerMode: row.providerMode,
      inputJson: row.inputJson,
      costCredits: row.costCredits,
      attempts: row.attempts,
      maxAttempts: row.maxAttempts,
      timeoutAt: row.timeoutAt,
      isDemo: row.isDemo,
      createdAt: row.createdAt,
    };
  }

  async noteClaimed(job: ClaimedJob): Promise<void> {
    await this.prisma.jobEvent.create({
      data: {
        id: nextJobEventId(),
        jobId: job.id,
        status: 'running',
        progress: 0,
        message: job.attempts > 1 ? `第 ${job.attempts} 次处理开始` : '开始处理',
        metaJson: JSON.stringify({ attempt: job.attempts }),
      },
    });
  }

  async reportProgress(jobId: string, attempt: number, progress: number, message?: string): Promise<boolean> {
    const clamped = clampProgress(progress);
    const updated = await this.prisma.generationJob.updateMany({
      where: { id: jobId, status: 'running', attempts: attempt },
      data: { progress: clamped },
    });
    if (updated.count === 0) {
      return false;
    }
    await this.prisma.jobEvent.create({
      data: { id: nextJobEventId(), jobId, status: 'running', progress: clamped, message: message ?? null },
    });
    return true;
  }

  async markSucceeded(
    job: ClaimedJob,
    result: { meta?: Record<string, unknown>; results?: JobResultArtifact[] } = {},
  ): Promise<'succeeded' | 'discarded'> {
    const now = new Date();
    const artifacts = result.results ?? [];
    return this.runTransaction(async (tx) => {
      const updated = await tx.generationJob.updateMany({
        where: { id: job.id, status: 'running', attempts: job.attempts },
        data: {
          status: 'succeeded',
          progress: 100,
          finishedAt: now,
          heartbeatAt: null,
          timeoutAt: null,
          errorCode: null,
          errorMessage: null,
        },
      });
      if (updated.count === 0) {
        return 'discarded' as const;
      }
      // 结果产物与终态在同一事务内落库：要么全部可见，要么整体回滚（文件由 Worker 负责清理）
      for (const [index, artifact] of artifacts.entries()) {
        await tx.generationResult.create({
          data: {
            jobId: job.id,
            workspaceId: job.workspaceId,
            resultType: artifact.resultType,
            storageKey: artifact.storageKey,
            thumbnailKey: artifact.thumbnailKey ?? null,
            mimeType: artifact.mimeType,
            width: artifact.width ?? null,
            height: artifact.height ?? null,
            durationMs: artifact.durationMs ?? null,
            textContent: artifact.textContent ?? null,
            metaJson: artifact.meta ? JSON.stringify(artifact.meta) : null,
            sortIndex: index,
            isDemo: artifact.isDemo,
          },
        });
      }
      const eventMeta = { ...(result.meta ?? {}), resultCount: artifacts.length };
      await tx.jobEvent.create({
        data: {
          id: nextJobEventId(),
          jobId: job.id,
          status: 'succeeded',
          progress: 100,
          message: job.isDemo ? '任务已完成（模拟结果，不代表真实生成）' : '任务已完成',
          metaJson: JSON.stringify(eventMeta),
        },
      });
      await writeAudit(tx, {
        workspaceId: job.workspaceId,
        actorUserId: job.userId,
        actorType: 'SYSTEM',
        action: 'job.succeeded',
        resourceType: 'job',
        resourceId: job.id,
        meta: {
          toolKey: job.toolKey,
          attempts: job.attempts,
          costCredits: job.costCredits,
          isDemo: job.isDemo,
          resultCount: artifacts.length,
        },
      });
      return 'succeeded' as const;
    });
  }

  /**
   * 记录一次执行失败：
   * - 可重试且 attempts < maxAttempts → 重新排队（保留扣费，不重复扣费）
   * - 否则 → failed 并恰好退回一次额度
   * - 条件更新未命中（任务已被取消/已完成/被新的 attempt 接管）→ discarded，不做任何变更
   */
  async markFailed(job: ClaimedJob, failure: JobFailureInput): Promise<'requeued' | 'failed' | 'discarded'> {
    const now = new Date();
    const message = failure.message.slice(0, 300);
    const canRetry = failure.retryable && job.attempts < job.maxAttempts;
    const timedOut = failure.source === 'timeout';

    return this.runTransaction(async (tx) => {
      if (canRetry) {
        const updated = await tx.generationJob.updateMany({
          where: { id: job.id, status: 'running', attempts: job.attempts },
          data: {
            status: 'queued',
            progress: 0,
            heartbeatAt: null,
            timeoutAt: null,
            errorCode: failure.code,
            errorMessage: message,
          },
        });
        if (updated.count === 0) {
          return 'discarded' as const;
        }
        await tx.jobEvent.create({
          data: {
            id: nextJobEventId(),
            jobId: job.id,
            status: 'queued',
            progress: 0,
            message: `${timedOut ? '任务执行超时' : '处理失败'}，已自动重新排队（第 ${job.attempts}/${job.maxAttempts} 次尝试）`,
            metaJson: JSON.stringify({
              code: failure.code,
              attempt: job.attempts,
              maxAttempts: job.maxAttempts,
              retry: true,
            }),
          },
        });
        await writeAudit(tx, {
          workspaceId: job.workspaceId,
          actorUserId: job.userId,
          actorType: 'SYSTEM',
          action: timedOut ? 'job.timeout' : 'job.requeued',
          resourceType: 'job',
          resourceId: job.id,
          meta: {
            toolKey: job.toolKey,
            attempts: job.attempts,
            maxAttempts: job.maxAttempts,
            errorCode: failure.code,
            retry: true,
          },
        });
        return 'requeued' as const;
      }

      const updated = await tx.generationJob.updateMany({
        where: { id: job.id, status: 'running', attempts: job.attempts },
        data: {
          status: 'failed',
          finishedAt: now,
          heartbeatAt: null,
          timeoutAt: null,
          errorCode: failure.code,
          errorMessage: message,
        },
      });
      if (updated.count === 0) {
        return 'discarded' as const;
      }
      const refundNote = timedOut ? '任务超时，额度已退回' : '任务失败，额度已退回';
      const refunded = await this.refundInTx(tx, job, refundNote);
      await tx.jobEvent.create({
        data: {
          id: nextJobEventId(),
          jobId: job.id,
          status: 'failed',
          progress: null,
          message: refunded ? refundNote : timedOut ? '任务执行超时' : '任务失败',
          metaJson: JSON.stringify({
            code: failure.code,
            attempts: job.attempts,
            maxAttempts: job.maxAttempts,
            refunded,
          }),
        },
      });
      await writeAudit(tx, {
        workspaceId: job.workspaceId,
        actorUserId: job.userId,
        actorType: 'SYSTEM',
        action: timedOut ? 'job.timeout' : 'job.failed',
        resourceType: 'job',
        resourceId: job.id,
        meta: {
          toolKey: job.toolKey,
          attempts: job.attempts,
          maxAttempts: job.maxAttempts,
          errorCode: failure.code,
          refunded,
          costCredits: job.costCredits,
        },
      });
      return 'failed' as const;
    });
  }

  /** 清理超时（timeoutAt 已过）或心跳丢失的 running 任务：未耗尽次数则重新排队，否则失败并退款。 */
  async recoverStaleJobs(options: { now?: Date; batchSize?: number } = {}): Promise<RecoverStaleResult> {
    const now = options.now ?? new Date();
    const batchSize = options.batchSize ?? 50;
    const staleBefore = new Date(now.getTime() - this.options.leaseTimeoutMs);
    const stale = await this.prisma.generationJob.findMany({
      where: {
        status: 'running',
        OR: [
          { timeoutAt: { lte: now } },
          { timeoutAt: null, heartbeatAt: { lte: staleBefore } },
          { timeoutAt: null, heartbeatAt: null, startedAt: { lte: staleBefore } },
        ],
      },
      orderBy: [{ timeoutAt: 'asc' }, { createdAt: 'asc' }],
      take: batchSize,
    });

    const result: RecoverStaleResult = { requeued: 0, failed: 0, discarded: 0 };
    for (const row of stale) {
      const outcome = await this.markFailed(this.toClaimed(row), {
        code: JOB_ERROR_CODES.TIMEOUT,
        message: '任务执行超时',
        retryable: true,
        source: 'timeout',
      });
      result[outcome] += 1;
    }
    return result;
  }

  /** 记录一次 Provider/处理器调用（脱敏：只保存输入摘要、哈希与长度，不保存原文）。 */
  async recordInvocation(
    job: ClaimedJob,
    info: { status: string; durationMs: number; errorCode: string | null },
  ): Promise<void> {
    try {
      const tool = this.registry.get(job.toolKey);
      let inputSummary: Record<string, unknown> = {};
      if (tool) {
        try {
          const parsed = tool.inputSchema.safeParse(JSON.parse(job.inputJson));
          if (parsed.success) {
            inputSummary = tool.summarizeInput(parsed.data);
          }
        } catch {
          inputSummary = {};
        }
      }
      const paramsSummary = JSON.stringify({
        inputSummary,
        inputHash: createHash('sha256').update(job.inputJson).digest('hex').slice(0, 16),
        inputBytes: Buffer.byteLength(job.inputJson, 'utf8'),
      });
      await this.prisma.providerInvocation.create({
        data: {
          jobId: job.id,
          workspaceId: job.workspaceId,
          userId: job.userId,
          providerKey: job.providerKey,
          modelKey: job.modelKey,
          providerMode: job.providerMode,
          attempt: job.attempts,
          paramsSummary,
          costCredits: job.costCredits,
          durationMs: Math.max(0, Math.round(info.durationMs)),
          status: info.status,
          errorCode: info.errorCode,
          moderated: false,
        },
      });
    } catch {
      // 调用日志写入失败不影响任务结果
    }
  }

  /** 供测试与运维脚本使用：按查询对象访问底层客户端 */
  get client(): PrismaClient {
    return this.prisma;
  }
}
