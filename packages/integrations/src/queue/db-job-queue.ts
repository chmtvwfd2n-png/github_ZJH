import type { PrismaClient } from '@mfaa/db';
import type { ClaimOptions, ClaimedJob, HeartbeatTarget, JobQueue, QueueJobReference } from '@mfaa/core';

/**
 * 数据库轮询队列适配器（本地开发/测试/演示默认）：
 * - 以 GenerationJob 行本身作为队列，Worker 轮询领取；enqueue 为空操作
 * - claimNext 通过 `where { id, status: 'queued', attempts }` 的带条件更新保证同一任务只会被一个 Worker 领取
 * - heartbeat 仅续期仍在运行的当前 attempt，任务被取消或已被重新排队时返回 false
 * - 注意：SQLite 为单写者，API 与 Worker 分属两个进程时并发写入依赖 SQLite 的 busy 重试；生产请使用 PostgreSQL（或后续的 BullMQ 适配器）
 */
export class DbJobQueue implements JobQueue {
  readonly name = 'db';

  constructor(private readonly prisma: PrismaClient) {}

  isConfigured(): boolean {
    return true;
  }

  missingConfig(): string[] {
    return [];
  }

  async enqueue(_ref: QueueJobReference): Promise<void> {
    // 任务已在提交事务中写入 queued 状态，Worker 通过轮询领取
  }

  async claimNext(options: ClaimOptions): Promise<ClaimedJob | null> {
    const now = options.now ?? new Date();
    for (let round = 0; round < 5; round += 1) {
      const candidate = await this.prisma.generationJob.findFirst({
        where: { status: 'queued' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, attempts: true, startedAt: true },
      });
      if (!candidate) {
        return null;
      }
      const timeoutAt = new Date(now.getTime() + options.leaseTimeoutMs);
      const updated = await this.prisma.generationJob.updateMany({
        where: { id: candidate.id, status: 'queued', attempts: candidate.attempts },
        data: {
          status: 'running',
          attempts: { increment: 1 },
          startedAt: candidate.startedAt ?? now,
          heartbeatAt: now,
          timeoutAt,
          cancelRequestedAt: null,
        },
      });
      if (updated.count === 0) {
        continue;
      }
      const job = await this.prisma.generationJob.findUnique({ where: { id: candidate.id } });
      if (!job) {
        return null;
      }
      return {
        id: job.id,
        workspaceId: job.workspaceId,
        userId: job.userId,
        toolKey: job.toolKey,
        providerKey: job.providerKey,
        modelKey: job.modelKey,
        providerMode: job.providerMode,
        inputJson: job.inputJson,
        costCredits: job.costCredits,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
        timeoutAt: job.timeoutAt,
        isDemo: job.isDemo,
        createdAt: job.createdAt,
      };
    }
    return null;
  }

  async heartbeat(target: HeartbeatTarget, options: ClaimOptions): Promise<boolean> {
    const now = options.now ?? new Date();
    const updated = await this.prisma.generationJob.updateMany({
      where: {
        id: target.jobId,
        workspaceId: target.workspaceId,
        status: 'running',
        attempts: target.attempt,
      },
      data: {
        heartbeatAt: now,
        timeoutAt: new Date(now.getTime() + options.leaseTimeoutMs),
      },
    });
    return updated.count === 1;
  }
}
