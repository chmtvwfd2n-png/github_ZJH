import { imageToImageInputSchema, textToImageInputSchema } from '@mfaa/contracts';
import {
  IMAGE_TO_IMAGE_TOOL_KEY,
  JobPermanentError,
  TEXT_TO_IMAGE_TOOL_KEY,
  type ImageGenerationProvider,
  type JobExecutionContext,
  type JobExecutionResult,
  type JobHandler,
  type StorageProvider,
} from '@mfaa/core';
import type { PrismaClient } from '@mfaa/db';

export interface ImageGenerationHandlerDeps {
  prisma: PrismaClient;
  storage: StorageProvider;
  provider: ImageGenerationProvider;
}

/**
 * 图片工具（文生图 / 图生图）的任务处理器：解析输入 → 必要时读取参考图资产 → 调用 ImageGenerationProvider。
 * 参考图必须属于任务所在工作空间、未删除且为图片素材；否则以永久错误失败并退款。
 */
export class ImageGenerationHandler implements JobHandler {
  constructor(
    readonly toolKey: string,
    private readonly deps: ImageGenerationHandlerDeps,
  ) {
    if (toolKey !== TEXT_TO_IMAGE_TOOL_KEY && toolKey !== IMAGE_TO_IMAGE_TOOL_KEY) {
      throw new Error(`ImageGenerationHandler 不支持的工具：${toolKey}`);
    }
  }

  async execute(ctx: JobExecutionContext): Promise<JobExecutionResult> {
    const { job } = ctx;
    const provider = this.deps.provider;

    if (this.toolKey === TEXT_TO_IMAGE_TOOL_KEY) {
      const input = textToImageInputSchema.parse(ctx.input);
      const results = await provider.generate(
        {
          toolKey: this.toolKey,
          prompt: input.prompt,
          ...(input.negativePrompt ? { negativePrompt: input.negativePrompt } : {}),
          style: input.style,
          aspectRatio: input.aspectRatio,
          count: input.count,
        },
        { job, signal: ctx.signal, reportProgress: ctx.reportProgress },
      );
      return { meta: { provider: provider.key, mock: provider.mode === 'MOCK', count: results.length }, results };
    }

    const input = imageToImageInputSchema.parse(ctx.input);
    const asset = await this.deps.prisma.asset.findFirst({
      where: { id: input.assetId, workspaceId: job.workspaceId, deletedAt: null, kind: 'IMAGE' },
      select: { storageKey: true, mimeType: true },
    });
    if (!asset) {
      throw new JobPermanentError('REFERENCE_ASSET_NOT_FOUND', '参考图不存在或已被删除，请重新选择参考图');
    }
    const results = await provider.generate(
      {
        toolKey: this.toolKey,
        prompt: input.prompt,
        ...(input.negativePrompt ? { negativePrompt: input.negativePrompt } : {}),
        style: input.style,
        aspectRatio: '1:1',
        count: 1,
        strength: input.strength,
        reference: { storageKey: asset.storageKey, mimeType: asset.mimeType },
      },
      { job, signal: ctx.signal, reportProgress: ctx.reportProgress },
    );
    return { meta: { provider: provider.key, mock: provider.mode === 'MOCK', count: results.length }, results };
  }
}

/** 根据引擎模式创建图片工具处理器集合（key 为工具标识）。 */
export function createImageToolHandlers(deps: ImageGenerationHandlerDeps): Map<string, JobHandler> {
  return new Map<string, JobHandler>([
    [TEXT_TO_IMAGE_TOOL_KEY, new ImageGenerationHandler(TEXT_TO_IMAGE_TOOL_KEY, deps)],
    [IMAGE_TO_IMAGE_TOOL_KEY, new ImageGenerationHandler(IMAGE_TO_IMAGE_TOOL_KEY, deps)],
  ]);
}
