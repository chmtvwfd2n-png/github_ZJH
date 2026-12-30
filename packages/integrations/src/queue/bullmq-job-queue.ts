import { ERROR_CODES } from '@mfaa/contracts';
import { AppError, type ClaimOptions, type ClaimedJob, type HeartbeatTarget, type JobQueue } from '@mfaa/core';

/**
 * Redis / BullMQ 队列适配器骨架（生产预留）：
 * 当前不接入任何 Redis/BullMQ SDK，也不伪造入队成功；始终视为未就绪。
 * 真实实现需要：REDIS_URL、队列名与命名空间、重试/退避策略、任务去重与幂等键、
 * 心跳/锁续期、优雅关闭、死信处理以及 BullMQ Worker 与数据库状态机的一致性设计。
 */
export class BullMqJobQueue implements JobQueue {
  readonly name = 'BullMQ (Redis)';

  constructor(private readonly env: Record<string, string | undefined>) {}

  missingConfig(): string[] {
    const missing: string[] = [];
    if (!this.env.REDIS_URL) {
      missing.push('REDIS_URL');
    }
    return missing;
  }

  isConfigured(): boolean {
    // 即使配置了 REDIS_URL，适配器也尚未实现真实 SDK 接入
    return false;
  }

  private notAvailable(): AppError {
    const missing = this.missingConfig();
    const detail = missing.length > 0 ? `缺少配置：${missing.join('、')}` : '适配器尚未实现真实 SDK 接入';
    return new AppError(
      ERROR_CODES.QUEUE_NOT_CONFIGURED,
      503,
      `Redis/BullMQ 队列适配器当前仅骨架（${detail}）。本地/演示请使用 QUEUE_DRIVER=db。`,
    );
  }

  async enqueue(): Promise<void> {
    throw this.notAvailable();
  }

  async claimNext(_options: ClaimOptions): Promise<ClaimedJob | null> {
    throw this.notAvailable();
  }

  async heartbeat(_target: HeartbeatTarget, _options: ClaimOptions): Promise<boolean> {
    throw this.notAvailable();
  }
}
