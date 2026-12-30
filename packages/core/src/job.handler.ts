import type { ClaimedJob } from './queue.port';

export interface JobExecutionContext {
  job: ClaimedJob;
  input: unknown;
  attempt: number;
  signal: AbortSignal;
  reportProgress(progress: number, message?: string): Promise<void>;
}

/** 处理器产出的单个结果产物（文件已写入 StorageProvider）；由 JobService 在成功事务内写入 GenerationResult。 */
export interface JobResultArtifact {
  resultType: string;
  storageKey: string;
  thumbnailKey?: string | null;
  mimeType: string;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
  textContent?: string | null;
  /** 结果元数据（脱敏，如 { mock: true, watermark: true, style, seed }） */
  meta?: Record<string, unknown>;
  /** 模拟/演示结果必须为 true */
  isDemo: boolean;
}

export interface JobExecutionResult {
  /** 仅存放脱敏后的结果元数据（如长度、哈希），不得写入完整提示词或密钥 */
  meta?: Record<string, unknown>;
  /** 结果产物列表，按顺序写入 GenerationResult（sortIndex 从 0 开始） */
  results?: JobResultArtifact[];
}

/** 任务处理器：由 Worker 按 toolKey 注册；与 Provider 适配器一一对应，业务层不直接调用供应商 SDK。 */
export interface JobHandler {
  readonly toolKey: string;
  execute(ctx: JobExecutionContext): Promise<JobExecutionResult>;
}
