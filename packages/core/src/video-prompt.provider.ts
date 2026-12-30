import type { JobResultArtifact } from './job.handler';
import type { ClaimedJob } from './queue.port';

export interface VideoPromptReferenceInput {
  /** 视频素材的存储键（Mock 不读取视频内容，仅记录用于未来真实供应商接入） */
  storageKey: string;
  mimeType: string;
  originalName: string;
  sizeBytes: number;
  durationMs?: number | null;
}

export interface VideoPromptRequest {
  toolKey: string;
  reference: VideoPromptReferenceInput;
  /** 复用目标（文生视频 / 图生视频 / 混剪） */
  purpose: string;
  /** 分析重点（镜头与画面 / 节奏与剪辑 / 口播文案） */
  focus: string;
}

export interface VideoPromptContext {
  job: ClaimedJob;
  signal: AbortSignal;
  reportProgress(progress: number, message?: string): Promise<void>;
}

/**
 * 视频反推提示词 Provider 接口：
 * - MockVideoPromptProvider：不解析视频画面/音频/字幕内容，仅根据文件信息与所选选项生成确定性的
 *   结构化提示词模板（写入结果 textContent）与结果卡片 PNG（带“演示结果”水印与 EXIF/XMP 元数据）
 * - RealVideoPromptProvider：真实供应商适配器骨架，缺少配置时明确返回未配置错误，不编造接口
 * 供应商 SDK/HTTP 调用与密钥读取只应存在于 packages/integrations。
 */
export interface VideoPromptProvider {
  readonly key: string;
  readonly mode: 'MOCK' | 'REAL';
  isConfigured(): boolean;
  missingConfig(): string[];
  /** 生成反推结果并把卡片文件写入存储，返回结果产物（此时文件已落盘；失败时应自行清理已写入的文件） */
  generate(request: VideoPromptRequest, context: VideoPromptContext): Promise<JobResultArtifact[]>;
}
