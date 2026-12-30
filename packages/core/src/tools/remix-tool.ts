import {
  ERROR_CODES,
  REMIX_TOOL_KEY,
  remixCost,
  remixInputSchema,
  type EngineMode,
  type RemixInput,
} from '@mfaa/contracts';

import { AppError } from '../errors';
import type { GenerationTool } from '../tool.registry';

export { REMIX_TOOL_KEY };

export const MOCK_REMIX_PROVIDER_KEY = 'mock.remix';
export const REAL_REMIX_PROVIDER_KEY = 'real.remix';

/** Mock 混剪可接受的素材类型（暂不支持音频素材） */
export const REMIX_ALLOWED_ASSET_KINDS = ['IMAGE', 'VIDEO'] as const;

/** 真实混剪供应商尚未接入时，明确返回 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费，也不编造接口。 */
export function realRemixProviderNotConfiguredError(): AppError {
  return new AppError(
    ERROR_CODES.PROVIDER_NOT_CONFIGURED,
    503,
    '真实混剪供应商尚未配置，当前无法提交任务；请使用模拟模式（PROVIDER_MODE=mock）或等待管理员完成供应商接入',
  );
}

/**
 * 混剪工具定义：按成片总时长 12 点/秒（占位价：4/6/8 秒 = 48/72/96 点）；
 * 所选素材（2–6 个，不重复）必须全部属于当前工作空间、未删除且为图片或视频素材
 * （否则 400 VALIDATION_ERROR，不创建任务、不扣费）。
 * 结果带演示标识（本地合成的图片镜头运动 / 视频占位卡与文字排版示意视频，不是真实剪辑成片）。
 */
export function createRemixTool(mode: EngineMode): GenerationTool<RemixInput> {
  const mock = mode === 'mock';
  return {
    key: REMIX_TOOL_KEY,
    displayName: '混剪',
    description: '选择多个图片与视频素材，按顺序设置比例、时长与转场，快速组合成营销短视频（当前为模拟演示）。',
    internal: false,
    providerKey: mock ? MOCK_REMIX_PROVIDER_KEY : REAL_REMIX_PROVIDER_KEY,
    providerMode: mock ? 'MOCK' : 'REAL',
    isDemo: mock,
    inputSchema: remixInputSchema,
    estimateCost: (input) => remixCost(input.durationSeconds),
    summarizeInput: (input) => ({
      assetCount: input.assetIds.length,
      aspectRatio: input.aspectRatio,
      durationSeconds: input.durationSeconds,
      transition: input.transition,
      hasCaption: Boolean(input.caption),
      ...(input.caption ? { captionLength: Array.from(input.caption).length } : {}),
    }),
    validateInput: async (input, context) => {
      const assets = await context.db.asset.findMany({
        where: { id: { in: input.assetIds }, workspaceId: context.workspaceId, deletedAt: null },
        select: { id: true, kind: true },
      });
      const byId = new Map(assets.map((asset) => [asset.id, asset]));
      const missing = input.assetIds.some((id) => !byId.has(id));
      if (missing) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, '所选素材不存在、已删除或不属于当前工作空间', [
          { path: 'assetIds', message: '所选素材不存在、已删除或不属于当前工作空间' },
        ]);
      }
      const unsupported = input.assetIds.some((id) => {
        const kind = byId.get(id)?.kind;
        return kind !== 'IMAGE' && kind !== 'VIDEO';
      });
      if (unsupported) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, '混剪暂只支持图片与视频素材（不支持音频）', [
          { path: 'assetIds', message: '混剪暂只支持图片与视频素材（不支持音频）' },
        ]);
      }
    },
    ...(mock ? {} : { unavailable: realRemixProviderNotConfiguredError }),
  };
}
