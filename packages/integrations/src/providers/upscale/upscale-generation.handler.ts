import { upscaleInputSchema } from '@mfaa/contracts';
import {
  JobPermanentError,
  UPSCALE_TOOL_KEY,
  type JobExecutionContext,
  type JobExecutionResult,
  type JobHandler,
  type UpscaleGenerationProvider,
} from '@mfaa/core';
import type { PrismaClient } from '@mfaa/db';

export interface UpscaleGenerationHandlerDeps {
  prisma: PrismaClient;
  provider: UpscaleGenerationProvider;
}

/**
 * 高清修复任务处理器：解析输入 → 复核待修复图片资产仍属于任务所在工作空间、未删除且为图片素材
 * （否则以永久错误 REFERENCE_IMAGE_NOT_FOUND 失败并退款）→ 调用 UpscaleGenerationProvider。
 */
export class UpscaleGenerationHandler implements JobHandler {
  readonly toolKey = UPSCALE_TOOL_KEY;

  constructor(private readonly deps: UpscaleGenerationHandlerDeps) {}

  async execute(ctx: JobExecutionContext): Promise<JobExecutionResult> {
    const input = upscaleInputSchema.parse(ctx.input);
    const asset = await this.deps.prisma.asset.findFirst({
      where: { id: input.assetId, workspaceId: ctx.job.workspaceId, deletedAt: null, kind: 'IMAGE' },
      select: { storageKey: true, mimeType: true },
    });
    if (!asset) {
      throw new JobPermanentError('REFERENCE_IMAGE_NOT_FOUND', '图片不存在或已被删除，请重新选择要修复的图片');
    }
    const provider = this.deps.provider;
    const results = await provider.generate(
      {
        toolKey: this.toolKey,
        factor: input.factor,
        sharpen: input.sharpen,
        reference: { storageKey: asset.storageKey, mimeType: asset.mimeType },
      },
      { job: ctx.job, signal: ctx.signal, reportProgress: ctx.reportProgress },
    );
    return {
      meta: { provider: provider.key, mock: provider.mode === 'MOCK', count: results.length },
      results,
    };
  }
}

/** 创建高清修复工具处理器集合（key 为工具标识）。 */
export function createUpscaleToolHandlers(deps: UpscaleGenerationHandlerDeps): Map<string, JobHandler> {
  return new Map<string, JobHandler>([[UPSCALE_TOOL_KEY, new UpscaleGenerationHandler(deps)]]);
}
