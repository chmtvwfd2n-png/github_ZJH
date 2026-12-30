import type { VideoAspectRatio, VideoStyle } from '@mfaa/contracts';

import type { JobResultArtifact } from './job.handler';
import type { ClaimedJob } from './queue.port';

export interface VideoReferenceInput {
  storageKey: string;
  mimeType: string;
}

export interface VideoGenerationRequest {
  toolKey: string;
  /** 画面描述（同时用于演示视频的分镜文字排版示意，不解析画面语义） */
  prompt: string;
  /** 可选的视频画面字幕（叠加在每段画面底部） */
  caption?: string;
  style: VideoStyle;
  aspectRatio: VideoAspectRatio;
  /** 视频时长（秒），文生视频 / 图生视频为 4 / 6 / 8 */
  durationSeconds: number;
  /** 图生视频参考图（文生视频为空） */
  reference?: VideoReferenceInput;
  /** 图生视频运动幅度（0.1–1）：控制参考图镜头缩放/平移幅度 */
  motion?: number;
}

export interface VideoGenerationContext {
  job: ClaimedJob;
  signal: AbortSignal;
  reportProgress(progress: number, message?: string): Promise<void>;
}

/**
 * 视频生成 Provider 接口：
 * - MockVideoProvider：用 sharp 渲染分镜图层并用本地 ffmpeg 合成带“演示结果”水印与元数据的 MP4 示例视频
 *   （动态图形与文字排版示意，不调用任何外部服务）
 * - RealVideoProvider：真实供应商适配器骨架，缺少配置时明确返回未配置错误，不编造接口
 * 供应商 SDK/HTTP 调用与密钥读取只应存在于 packages/integrations。
 */
export interface VideoGenerationProvider {
  readonly key: string;
  readonly mode: 'MOCK' | 'REAL';
  isConfigured(): boolean;
  missingConfig(): string[];
  /** 生成演示视频并把文件写入存储，返回结果产物（此时文件已落盘；失败时应自行清理已写入的文件） */
  generate(request: VideoGenerationRequest, context: VideoGenerationContext): Promise<JobResultArtifact[]>;
}
