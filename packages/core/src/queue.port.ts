/**
 * 任务队列端口：业务层只依赖此接口，不感知底层队列实现。
 * - 数据库适配器（本地/测试默认）：任务状态以 GenerationJob 行为事实来源，Worker 轮询领取；
 *   enqueue 为空操作，claimNext 通过带条件的原子更新领取，heartbeat 续期租约。
 * - BullMQ/Redis 适配器（生产骨架，尚未实现）：实现同一接口后可直接替换。
 */

export interface QueueJobReference {
  jobId: string;
  workspaceId: string;
}

export interface ClaimedJob {
  id: string;
  workspaceId: string;
  userId: string;
  toolKey: string;
  providerKey: string;
  modelKey: string | null;
  providerMode: string;
  inputJson: string;
  costCredits: number;
  /** 已包含本次领取的尝试次数（从 1 开始） */
  attempts: number;
  maxAttempts: number;
  timeoutAt: Date | null;
  isDemo: boolean;
  createdAt: Date;
}

export interface ClaimOptions {
  /** 本次执行的租约时长（毫秒）；领取时写入 timeoutAt，心跳时顺延 */
  leaseTimeoutMs: number;
  now?: Date;
}

export interface HeartbeatTarget extends QueueJobReference {
  /** 领取时得到的尝试次数；用于隔离迟到的旧执行者 */
  attempt: number;
}

export interface JobQueue {
  readonly name: string;
  isConfigured(): boolean;
  missingConfig(): string[];
  /** 任务落库后通知队列；DB 适配器为空操作，队列异常应抛出错误由调用方处理 */
  enqueue(ref: QueueJobReference): Promise<void>;
  /** 原子领取下一个 queued 任务并置为 running（attempts + 1），无任务时返回 null */
  claimNext(options: ClaimOptions): Promise<ClaimedJob | null>;
  /** 续期当前 attempt 的租约；任务已不在该 attempt 的 running 状态时返回 false */
  heartbeat(target: HeartbeatTarget, options: ClaimOptions): Promise<boolean>;
}
