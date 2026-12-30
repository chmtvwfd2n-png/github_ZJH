import type { ImageAspectRatio, ImageStyle } from '@mfaa/contracts';

import type { JobResultArtifact } from './job.handler';
import type { ClaimedJob } from './queue.port';

export interface ImageReferenceInput {
  storageKey: string;
  mimeType: string;
}

export interface ImageGenerationRequest {
  toolKey: string;
  prompt: string;
  negativePrompt?: string;
  style: ImageStyle;
  aspectRatio: ImageAspectRatio;
  /** 生成张数（文生图 1–4；图生图固定 1） */
  count: number;
  /** 图生图重绘强度（0.05–1） */
  strength?: number;
  /** 图生图参考图 */
  reference?: ImageReferenceInput;
}

export interface ImageGenerationContext {
  job: ClaimedJob;
  signal: AbortSignal;
  reportProgress(progress: number, message?: string): Promise<void>;
}

/**
 * 图片生成 Provider 接口：
 * - MockImageProvider：用 sharp 合成带“演示生成”水印与元数据的演示图片（不调用任何外部服务）
 * - RealImageProvider：真实供应商适配器骨架，缺少配置时明确返回未配置错误，不编造接口
 * 供应商 SDK/HTTP 调用与密钥读取只应存在于 packages/integrations。
 */
export interface ImageGenerationProvider {
  readonly key: string;
  readonly mode: 'MOCK' | 'REAL';
  isConfigured(): boolean;
  missingConfig(): string[];
  /** 生成图片并把文件写入存储，返回结果产物（此时文件已落盘；失败时应自行清理已写入的文件） */
  generate(request: ImageGenerationRequest, context: ImageGenerationContext): Promise<JobResultArtifact[]>;
}
