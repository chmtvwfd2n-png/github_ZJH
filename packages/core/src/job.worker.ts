import {
  isJobPermanentError,
  isJobRetryableError,
  JOB_ERROR_CODES,
  JobPermanentError,
} from './job.errors';
import type { JobHandler, JobResultArtifact } from './job.handler';
import type { JobService } from './job.service';
import type { ClaimedJob, JobQueue } from './queue.port';
import type { StorageProvider } from './storage.port';

export type JobWorkerLogger = (event: string, data: Record<string, unknown>) => void;

export interface JobWorkerOptions {
  /** 单次执行租约（毫秒）：超过后中止处理器并按超时处理 */
  leaseTimeoutMs: number;
  /** 心跳间隔：续期租约并感知任务被取消/接管；应明显小于 leaseTimeoutMs */
  heartbeatIntervalMs: number;
  pollIntervalMs: number;
  maxJobsPerTick?: number;
  logger?: JobWorkerLogger;
  /** 用于清理被丢弃执行所产出的结果文件（可选） */
  storage?: StorageProvider;
}

export interface JobWorkerStats {
  ticks: number;
  claimed: number;
  succeeded: number;
  failed: number;
  requeued: number;
  discarded: number;
  recovered: number;
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

type AttemptFailure = {
  code: string;
  message: string;
  retryable: boolean;
  source: 'handler' | 'timeout';
};

/**
 * 任务 Worker 运行时（与进程入口解耦，便于测试）：
 * tick()：先清理超时/心跳过期的 running 任务，再逐个领取 queued 任务执行直至队列为空。
 * 执行期间定时心跳续期租约；心跳失败（任务被取消或已被重新排队）会中止处理器，迟到的结果被丢弃。
 * 日志只记录 jobId / toolKey / attempt / 耗时 / 状态 / 错误码，不记录输入原文、密钥或 Token。
 */
export class JobWorker {
  readonly stats: JobWorkerStats = {
    ticks: 0,
    claimed: 0,
    succeeded: 0,
    failed: 0,
    requeued: 0,
    discarded: 0,
    recovered: 0,
  };

  constructor(
    private readonly queue: JobQueue,
    private readonly jobService: JobService,
    private readonly handlers: ReadonlyMap<string, JobHandler>,
    private readonly options: JobWorkerOptions,
  ) {}

  private log(event: string, data: Record<string, unknown> = {}): void {
    this.options.logger?.(event, data);
  }

  async tick(): Promise<{ recovered: number; processed: number }> {
    this.stats.ticks += 1;
    const recovery = await this.jobService.recoverStaleJobs();
    const recovered = recovery.requeued + recovery.failed;
    this.stats.recovered += recovered;
    if (recovered > 0) {
      this.log('job.recovered', {
        requeued: recovery.requeued,
        failed: recovery.failed,
        discarded: recovery.discarded,
      });
    }

    let processed = 0;
    const maxJobs = this.options.maxJobsPerTick ?? 10;
    while (processed < maxJobs) {
      const job = await this.queue.claimNext({ leaseTimeoutMs: this.options.leaseTimeoutMs });
      if (!job) {
        break;
      }
      this.stats.claimed += 1;
      await this.execute(job);
      processed += 1;
    }
    return { recovered, processed };
  }

  async run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        const result = await this.tick();
        if (result.processed === 0 && result.recovered === 0) {
          await abortableDelay(this.options.pollIntervalMs, signal);
        }
      } catch (error) {
        this.log('worker.tick_failed', {
          error: error instanceof Error ? error.message.slice(0, 300) : String(error),
        });
        await abortableDelay(this.options.pollIntervalMs, signal);
      }
    }
  }

  private async execute(job: ClaimedJob): Promise<void> {
    const startedAt = Date.now();
    this.log('job.running', {
      jobId: job.id,
      toolKey: job.toolKey,
      attempt: job.attempts,
      maxAttempts: job.maxAttempts,
    });
    try {
      await this.jobService.noteClaimed(job);
    } catch {
      this.log('job.event_failed', { jobId: job.id });
    }

    const handler = this.handlers.get(job.toolKey);
    const controller = new AbortController();
    const heartbeatController = new AbortController();
    let abortReason: 'timeout' | 'cancelled' | null = null;
    let leaseTimer: ReturnType<typeof setTimeout> | undefined;

    const armLeaseTimer = (): void => {
      if (leaseTimer) {
        clearTimeout(leaseTimer);
      }
      leaseTimer = setTimeout(() => {
        if (abortReason === null) {
          abortReason = 'timeout';
        }
        controller.abort();
        heartbeatController.abort();
      }, this.options.leaseTimeoutMs);
    };
    armLeaseTimer();

    const heartbeatLoop = (async () => {
      while (!heartbeatController.signal.aborted) {
        await abortableDelay(this.options.heartbeatIntervalMs, heartbeatController.signal);
        if (heartbeatController.signal.aborted) {
          break;
        }
        try {
          const ok = await this.queue.heartbeat(
            { jobId: job.id, workspaceId: job.workspaceId, attempt: job.attempts },
            { leaseTimeoutMs: this.options.leaseTimeoutMs },
          );
          if (!ok) {
            if (abortReason === null) {
              abortReason = 'cancelled';
            }
            heartbeatController.abort();
            controller.abort();
            break;
          }
          if (abortReason === null) {
            armLeaseTimer();
          }
        } catch {
          this.log('job.heartbeat_failed', { jobId: job.id, attempt: job.attempts });
        }
      }
    })();

    let failure: AttemptFailure | null = null;
    let outcomeMeta: Record<string, unknown> | undefined;
    let outcomeResults: JobResultArtifact[] | undefined;
    let succeeded = false;

    try {
      if (!handler) {
        throw new JobPermanentError(JOB_ERROR_CODES.HANDLER_NOT_FOUND, '未找到任务处理器，无法执行该任务');
      }
      if (controller.signal.aborted) {
        throw new Error('任务已中止');
      }
      const input: unknown = JSON.parse(job.inputJson);
      const result = await handler.execute({
        job,
        input,
        attempt: job.attempts,
        signal: controller.signal,
        reportProgress: async (progress, message) => {
          await this.jobService.reportProgress(job.id, job.attempts, progress, message);
        },
      });
      outcomeMeta = result.meta;
      outcomeResults = result.results;
      succeeded = true;
    } catch (error) {
      if (abortReason === 'cancelled') {
        failure = null;
      } else if (abortReason === 'timeout') {
        failure = {
          code: JOB_ERROR_CODES.TIMEOUT,
          message: '任务执行超时',
          retryable: true,
          source: 'timeout',
        };
      } else if (isJobRetryableError(error)) {
        failure = { code: error.code, message: error.message, retryable: true, source: 'handler' };
      } else if (isJobPermanentError(error)) {
        failure = { code: error.code, message: error.message, retryable: false, source: 'handler' };
      } else {
        failure = {
          code: JOB_ERROR_CODES.INTERNAL,
          message: '任务处理失败，请稍后重试',
          retryable: true,
          source: 'handler',
        };
      }
    } finally {
      if (leaseTimer) {
        clearTimeout(leaseTimer);
      }
      heartbeatController.abort();
      await heartbeatLoop.catch(() => undefined);
    }

    const durationMs = Math.max(0, Date.now() - startedAt);

    if (abortReason === 'cancelled') {
      this.stats.discarded += 1;
      this.log('job.discarded', {
        jobId: job.id,
        toolKey: job.toolKey,
        attempt: job.attempts,
        durationMs,
        reason: 'cancelled',
      });
      await this.cleanupArtifacts(outcomeResults);
      await this.jobService.recordInvocation(job, { status: 'cancelled', durationMs, errorCode: null });
      return;
    }

    if (succeeded) {
      let status: 'succeeded' | 'discarded';
      try {
        status = await this.jobService.markSucceeded(job, {
          ...(outcomeMeta ? { meta: outcomeMeta } : {}),
          ...(outcomeResults && outcomeResults.length > 0 ? { results: outcomeResults } : {}),
        });
      } catch (error) {
        // 落库失败：清理已写入的结果文件，任务保持 running，由超时恢复逻辑重试或失败退款
        await this.cleanupArtifacts(outcomeResults);
        throw error;
      }
      if (status === 'succeeded') {
        this.stats.succeeded += 1;
        this.log('job.succeeded', {
          jobId: job.id,
          toolKey: job.toolKey,
          attempt: job.attempts,
          durationMs,
          status: 'succeeded',
          isDemo: job.isDemo,
          resultCount: outcomeResults?.length ?? 0,
        });
        await this.jobService.recordInvocation(job, { status: 'succeeded', durationMs, errorCode: null });
      } else {
        this.stats.discarded += 1;
        this.log('job.discarded', {
          jobId: job.id,
          toolKey: job.toolKey,
          attempt: job.attempts,
          durationMs,
          reason: 'state_changed',
        });
        await this.cleanupArtifacts(outcomeResults);
        await this.jobService.recordInvocation(job, { status: 'discarded', durationMs, errorCode: null });
      }
      return;
    }

    const finalFailure: AttemptFailure = failure ?? {
      code: JOB_ERROR_CODES.INTERNAL,
      message: '任务处理失败，请稍后重试',
      retryable: true,
      source: 'handler',
    };
    const outcome = await this.jobService.markFailed(job, finalFailure);
    if (outcome === 'requeued') {
      this.stats.requeued += 1;
      this.log('job.requeued', {
        jobId: job.id,
        toolKey: job.toolKey,
        attempt: job.attempts,
        maxAttempts: job.maxAttempts,
        durationMs,
        status: 'queued',
        errorCode: finalFailure.code,
        source: finalFailure.source,
      });
    } else if (outcome === 'failed') {
      this.stats.failed += 1;
      this.log('job.failed', {
        jobId: job.id,
        toolKey: job.toolKey,
        attempt: job.attempts,
        maxAttempts: job.maxAttempts,
        durationMs,
        status: 'failed',
        errorCode: finalFailure.code,
        source: finalFailure.source,
      });
    } else {
      this.stats.discarded += 1;
      this.log('job.discarded', {
        jobId: job.id,
        toolKey: job.toolKey,
        attempt: job.attempts,
        durationMs,
        reason: 'state_changed',
      });
    }
    await this.jobService.recordInvocation(job, {
      status: outcome === 'discarded' ? 'discarded' : finalFailure.source === 'timeout' ? 'timeout' : 'failed',
      durationMs,
      errorCode: finalFailure.code,
    });
  }

  /** 清理被丢弃/落库失败的结果文件（尽力而为，不影响任务状态） */
  private async cleanupArtifacts(results: readonly JobResultArtifact[] | undefined): Promise<void> {
    const storage = this.options.storage;
    if (!storage || !results || results.length === 0) {
      return;
    }
    for (const artifact of results) {
      try {
        await storage.delete(artifact.storageKey);
        if (artifact.thumbnailKey) {
          await storage.delete(artifact.thumbnailKey);
        }
      } catch {
        this.log('job.cleanup_failed', { storageKey: artifact.storageKey });
      }
    }
  }
}
