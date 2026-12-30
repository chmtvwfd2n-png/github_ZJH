import type { AvatarAspectRatio } from '@mfaa/contracts';

import type { JobResultArtifact } from './job.handler';
import type { ClaimedJob } from './queue.port';

export interface AvatarGenerationRequest {
  toolKey: string;
  /** 预设演示形象标识 */
  roleId: string;
  /** 预设演示音色标识（仅展示，不合成真实语音） */
  voiceId: string;
  script: string;
  /** 语速（0.8–1.5），影响演示视频时长 */
  speed: number;
  aspectRatio: AvatarAspectRatio;
}

export interface AvatarGenerationContext {
  job: ClaimedJob;
  signal: AbortSignal;
  reportProgress(progress: number, message?: string): Promise<void>;
}

/**
 * 数字人口播 Provider 接口：
 * - MockAvatarProvider：用 sharp 渲染演示画面并用本地 ffmpeg 合成带“演示结果”水印与元数据的 MP4 示例视频
 *   （仅字幕排版示意，不包含真实口播语音与真实数字人口型，不调用任何外部服务）
 * - RealAvatarProvider：真实供应商适配器骨架，缺少配置时明确返回未配置错误，不编造接口
 * 供应商 SDK/HTTP 调用与密钥读取只应存在于 packages/integrations。
 */
export interface AvatarGenerationProvider {
  readonly key: string;
  readonly mode: 'MOCK' | 'REAL';
  isConfigured(): boolean;
  missingConfig(): string[];
  /** 生成演示视频并把文件写入存储，返回结果产物（此时文件已落盘；失败时应自行清理已写入的文件） */
  generate(request: AvatarGenerationRequest, context: AvatarGenerationContext): Promise<JobResultArtifact[]>;
}
