import { IMAGE_TO_VIDEO_TOOL_KEY, TEXT_TO_VIDEO_TOOL_KEY, imageToVideoInputSchema, textToVideoInputSchema } from '@mfaa/contracts';
import {
  JobPermanentError,
  type JobExecutionContext,
  type JobExecutionResult,
  type JobHandler,
  type VideoGenerationProvider,
} from '@mfaa/core';
import type { PrismaClient } from '@mfaa/db';

export interface VideoGenerationHandlerDeps {
  provider: VideoGenerationProvider;
  /** 图生视频需要读取参考图资产（存储键与 MIME）；文生视频不使用 */
  prisma?: PrismaClient;
}

/**
 * 视频工具（文生视频 / 图生视频）的任务处理器：
 * - 文生视频：解析并再次校验输入 → 调用 VideoGenerationProvider
 * - 图生视频：解析输入 → 复核参考图资产仍属于任务所在工作空间、未删除且为图片素材
 *   （否则以永久错误 REFERENCE_IMAGE_NOT_FOUND 失败并退款）→ 调用 VideoGenerationProvider
 */
export class VideoGenerationHandler implements JobHandler {
  constructor(
    readonly toolKey: string,
    private readonly deps: VideoGenerationHandlerDeps,
  ) {
    if (toolKey !== TEXT_TO_VIDEO_TOOL_KEY && toolKey !== IMAGE_TO_VIDEO_TOOL_KEY) {
      throw new Error(`VideoGenerationHandler 不支持的工具：${toolKey}`);
    }
  }

  async execute(ctx: JobExecutionContext): Promise<JobExecutionResult> {
    const provider = this.deps.provider;

    if (this.toolKey === TEXT_TO_VIDEO_TOOL_KEY) {
      const input = textToVideoInputSchema.parse(ctx.input);
      const results = await provider.generate(
        {
          toolKey: this.toolKey,
          prompt: input.prompt,
          ...(input.caption ? { caption: input.caption } : {}),
          style: input.style,
          aspectRatio: input.aspectRatio,
          durationSeconds: input.durationSeconds,
        },
        { job: ctx.job, signal: ctx.signal, reportProgress: ctx.reportProgress },
      );
      return {
        meta: { provider: provider.key, mock: provider.mode === 'MOCK', count: results.length, hasAudio: false },
        results,
      };
    }

    const input = imageToVideoInputSchema.parse(ctx.input);
    const asset = this.deps.prisma
      ? await this.deps.prisma.asset.findFirst({
          where: { id: input.assetId, workspaceId: ctx.job.workspaceId, deletedAt: null, kind: 'IMAGE' },
          select: { storageKey: true, mimeType: true },
        })
      : null;
    if (!asset) {
      throw new JobPermanentError('REFERENCE_IMAGE_NOT_FOUND', '参考图不存在或已被删除，请重新选择参考图');
    }
    const results = await provider.generate(
      {
        toolKey: this.toolKey,
        prompt: input.prompt,
        ...(input.caption ? { caption: input.caption } : {}),
        style: input.style,
        aspectRatio: input.aspectRatio,
        durationSeconds: input.durationSeconds,
        motion: input.motion,
        reference: { storageKey: asset.storageKey, mimeType: asset.mimeType },
      },
      { job: ctx.job, signal: ctx.signal, reportProgress: ctx.reportProgress },
    );
    return {
      meta: { provider: provider.key, mock: provider.mode === 'MOCK', count: results.length, hasAudio: false },
      results,
    };
  }
}

/** 创建视频工具处理器集合（key 为工具标识）。 */
export function createVideoToolHandlers(deps: VideoGenerationHandlerDeps): Map<string, JobHandler> {
  return new Map<string, JobHandler>([
    [TEXT_TO_VIDEO_TOOL_KEY, new VideoGenerationHandler(TEXT_TO_VIDEO_TOOL_KEY, deps)],
    [IMAGE_TO_VIDEO_TOOL_KEY, new VideoGenerationHandler(IMAGE_TO_VIDEO_TOOL_KEY, deps)],
  ]);
}
