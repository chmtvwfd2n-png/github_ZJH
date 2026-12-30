import type { RemixTransition, VideoAspectRatio } from '@mfaa/contracts';

import type { JobResultArtifact } from './job.handler';
import type { ClaimedJob } from './queue.port';

export type RemixAssetKind = 'IMAGE' | 'VIDEO';

export interface RemixAssetInput {
  assetId: string;
  kind: RemixAssetKind;
  storageKey: string;
  mimeType: string;
  originalName: string;
}

export interface RemixRequest {
  toolKey: string;
  /** 按选择顺序排列的素材（2–6 个；图片或视频） */
  assets: RemixAssetInput[];
  aspectRatio: VideoAspectRatio;
  /** 成片总时长（秒），4 / 6 / 8，按片段均分 */
  durationSeconds: number;
  transition: RemixTransition;
  /** 可选的视频画面字幕（叠加在每段画面底部） */
  caption?: string;
}

export interface RemixContext {
  job: ClaimedJob;
  signal: AbortSignal;
  reportProgress(progress: number, message?: string): Promise<void>;
}

/**
 * 混剪 Provider 接口：
 * - MockRemixProvider：用 sharp 渲染图片素材的镜头缩放/平移示意与视频素材的占位卡，并用本地 ffmpeg
 *   合成带“演示结果 · MOCK · 非真实混剪成片”水印与元数据的 MP4 演示视频（不解析/不剪辑真实视频画面，无音轨）
 * - RealRemixProvider：真实供应商适配器骨架，缺少配置时明确返回未配置错误，不编造接口
 * 供应商 SDK/HTTP 调用与密钥读取只应存在于 packages/integrations。
 */
export interface RemixProvider {
  readonly key: string;
  readonly mode: 'MOCK' | 'REAL';
  isConfigured(): boolean;
  missingConfig(): string[];
  /** 生成混剪演示视频并把文件写入存储，返回结果产物（此时文件已落盘；失败时应自行清理已写入的文件） */
  generate(request: RemixRequest, context: RemixContext): Promise<JobResultArtifact[]>;
}
