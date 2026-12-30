import { REMIX_TOOL_KEY, remixInputSchema } from '@mfaa/contracts';
import {
  JobPermanentError,
  type JobExecutionContext,
  type JobExecutionResult,
  type JobHandler,
  type RemixAssetInput,
  type RemixProvider,
} from '@mfaa/core';
import type { PrismaClient } from '@mfaa/db';

export interface RemixHandlerDeps {
  prisma: PrismaClient;
  provider: RemixProvider;
}

/**
 * 混剪任务处理器：解析输入 → 按选择顺序复核每个素材仍属于任务所在工作空间、未删除且为图片或视频素材
 * （任一缺失时以永久错误 REFERENCE_ASSET_NOT_FOUND 失败并退款）→ 调用 RemixProvider。
 * Mock Provider 仅读取图片素材文件用于镜头运动示意；视频素材只按文件名称渲染占位卡，不读取视频内容。
 */
export class RemixHandler implements JobHandler {
  readonly toolKey = REMIX_TOOL_KEY;

  constructor(private readonly deps: RemixHandlerDeps) {}

  async execute(ctx: JobExecutionContext): Promise<JobExecutionResult> {
    const input = remixInputSchema.parse(ctx.input);
    const rows = await this.deps.prisma.asset.findMany({
      where: {
        id: { in: input.assetIds },
        workspaceId: ctx.job.workspaceId,
        deletedAt: null,
        kind: { in: ['IMAGE', 'VIDEO'] },
      },
      select: { id: true, kind: true, storageKey: true, mimeType: true, originalName: true },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const assets: RemixAssetInput[] = [];
    for (const id of input.assetIds) {
      const row = byId.get(id);
      if (!row) {
        throw new JobPermanentError('REFERENCE_ASSET_NOT_FOUND', '所选素材不存在或已被删除，请重新选择素材');
      }
      assets.push({
        assetId: row.id,
        kind: row.kind === 'VIDEO' ? 'VIDEO' : 'IMAGE',
        storageKey: row.storageKey,
        mimeType: row.mimeType,
        originalName: row.originalName,
      });
    }
    const provider = this.deps.provider;
    const results = await provider.generate(
      {
        toolKey: this.toolKey,
        assets,
        aspectRatio: input.aspectRatio,
        durationSeconds: input.durationSeconds,
        transition: input.transition,
        ...(input.caption ? { caption: input.caption } : {}),
      },
      { job: ctx.job, signal: ctx.signal, reportProgress: ctx.reportProgress },
    );
    return {
      meta: { provider: provider.key, mock: provider.mode === 'MOCK', count: results.length, hasAudio: false },
      results,
    };
  }
}

/** 创建混剪工具处理器集合（key 为工具标识）。 */
export function createRemixToolHandlers(deps: RemixHandlerDeps): Map<string, JobHandler> {
  return new Map<string, JobHandler>([[REMIX_TOOL_KEY, new RemixHandler(deps)]]);
}
