import type { JobResultArtifact } from './job.handler';
import type { ClaimedJob } from './queue.port';

export interface UpscaleReferenceInput {
  storageKey: string;
  mimeType: string;
}

export interface UpscaleGenerationRequest {
  toolKey: string;
  /** 放大倍数（2 / 4） */
  factor: number;
  /** 锐化强度（0–1） */
  sharpen: number;
  /** 待修复的图片素材（已由处理器校验属于任务工作空间且未删除） */
  reference: UpscaleReferenceInput;
}

export interface UpscaleGenerationContext {
  job: ClaimedJob;
  signal: AbortSignal;
  reportProgress(progress: number, message?: string): Promise<void>;
}

/**
 * 高清修复 Provider 接口：
 * - MockUpscaleProvider：用 sharp 在本地做 Lanczos3 重采样放大与可选锐化，并叠加演示水印与 EXIF/XMP 元数据
 *   （不是 AI 超分，不会补出真实细节；不调用任何外部服务）
 * - RealUpscaleProvider：真实供应商适配器骨架，缺少配置时明确返回未配置错误，不编造接口
 * 供应商 SDK/HTTP 调用与密钥读取只应存在于 packages/integrations。
 */
export interface UpscaleGenerationProvider {
  readonly key: string;
  readonly mode: 'MOCK' | 'REAL';
  isConfigured(): boolean;
  missingConfig(): string[];
  /** 生成修复结果并把文件写入存储，返回结果产物（此时文件已落盘；失败时应自行清理已写入的文件） */
  generate(request: UpscaleGenerationRequest, context: UpscaleGenerationContext): Promise<JobResultArtifact[]>;
}
