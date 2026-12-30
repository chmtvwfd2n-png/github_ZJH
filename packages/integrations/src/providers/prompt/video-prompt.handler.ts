import { videoToPromptInputSchema } from '@mfaa/contracts';
import {
  JobPermanentError,
  VIDEO_TO_PROMPT_TOOL_KEY,
  type JobExecutionContext,
  type JobExecutionResult,
  type JobHandler,
  type VideoPromptProvider,
} from '@mfaa/core';
import type { PrismaClient } from '@mfaa/db';

export interface VideoPromptHandlerDeps {
  prisma: PrismaClient;
  provider: VideoPromptProvider;
}

/**
 * 视频反推提示词任务处理器：解析输入 → 复核要分析的视频资产仍属于任务所在工作空间、未删除且为视频素材
 * （否则以永久错误 REFERENCE_VIDEO_NOT_FOUND 失败并退款）→ 调用 VideoPromptProvider。
 * 注意：Mock Provider 不会读取或解析视频文件内容，只使用资产的名称/类型/大小/时长等文件信息。
 */
export class VideoPromptHandler implements JobHandler {
  readonly toolKey = VIDEO_TO_PROMPT_TOOL_KEY;

  constructor(private readonly deps: VideoPromptHandlerDeps) {}

  async execute(ctx: JobExecutionContext): Promise<JobExecutionResult> {
    const input = videoToPromptInputSchema.parse(ctx.input);
    const asset = await this.deps.prisma.asset.findFirst({
      where: { id: input.assetId, workspaceId: ctx.job.workspaceId, deletedAt: null, kind: 'VIDEO' },
      select: { storageKey: true, mimeType: true, originalName: true, sizeBytes: true, durationMs: true },
    });
    if (!asset) {
      throw new JobPermanentError('REFERENCE_VIDEO_NOT_FOUND', '视频不存在或已被删除，请重新选择要分析的视频');
    }
    const provider = this.deps.provider;
    const results = await provider.generate(
      {
        toolKey: this.toolKey,
        reference: {
          storageKey: asset.storageKey,
          mimeType: asset.mimeType,
          originalName: asset.originalName,
          sizeBytes: asset.sizeBytes,
          durationMs: asset.durationMs,
        },
        purpose: input.purpose,
        focus: input.focus,
      },
      { job: ctx.job, signal: ctx.signal, reportProgress: ctx.reportProgress },
    );
    return {
      meta: { provider: provider.key, mock: provider.mode === 'MOCK', count: results.length },
      results,
    };
  }
}

/** 创建视频反推提示词工具处理器集合（key 为工具标识）。 */
export function createVideoPromptToolHandlers(deps: VideoPromptHandlerDeps): Map<string, JobHandler> {
  return new Map<string, JobHandler>([[VIDEO_TO_PROMPT_TOOL_KEY, new VideoPromptHandler(deps)]]);
}
