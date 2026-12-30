import {
  ERROR_CODES,
  UPSCALE_TOOL_KEY,
  upscaleCost,
  upscaleInputSchema,
  type EngineMode,
  type UpscaleInput,
} from '@mfaa/contracts';

import { AppError } from '../errors';
import type { GenerationTool } from '../tool.registry';

export { UPSCALE_TOOL_KEY };

export const MOCK_UPSCALE_PROVIDER_KEY = 'mock.upscale';
export const REAL_UPSCALE_PROVIDER_KEY = 'real.upscale';

/** 真实高清修复供应商尚未接入时，明确返回 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费，也不编造接口。 */
export function realUpscaleProviderNotConfiguredError(): AppError {
  return new AppError(
    ERROR_CODES.PROVIDER_NOT_CONFIGURED,
    503,
    '真实高清修复供应商尚未配置，当前无法提交任务；请使用模拟模式（PROVIDER_MODE=mock）或等待管理员完成供应商接入',
  );
}

/**
 * 高清修复工具定义：按放大倍数 2× = 10 点、4× = 20 点（占位价）；
 * 待修复图片必须属于当前工作空间、未删除且为图片素材（否则 400 VALIDATION_ERROR，不创建任务、不扣费）。
 * 结果带演示标识（本地 Lanczos3 放大 + 可选锐化，不是 AI 超分）。
 */
export function createUpscaleTool(mode: EngineMode): GenerationTool<UpscaleInput> {
  const mock = mode === 'mock';
  return {
    key: UPSCALE_TOOL_KEY,
    displayName: '高清修复',
    description: '选择图片素材，按 2× / 4× 放大并可选锐化，提升分辨率与清晰度（当前为模拟演示，本地放大非 AI 超分）。',
    internal: false,
    providerKey: mock ? MOCK_UPSCALE_PROVIDER_KEY : REAL_UPSCALE_PROVIDER_KEY,
    providerMode: mock ? 'MOCK' : 'REAL',
    isDemo: mock,
    inputSchema: upscaleInputSchema,
    estimateCost: (input) => upscaleCost(input.factor),
    summarizeInput: (input) => ({
      assetId: input.assetId,
      factor: input.factor,
      sharpen: input.sharpen,
    }),
    validateInput: async (input, context) => {
      const asset = await context.db.asset.findFirst({
        where: { id: input.assetId, workspaceId: context.workspaceId, deletedAt: null, kind: 'IMAGE' },
        select: { id: true },
      });
      if (!asset) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, '图片不存在或不属于当前工作空间', [
          { path: 'assetId', message: '图片不存在或不属于当前工作空间' },
        ]);
      }
    },
    ...(mock ? {} : { unavailable: realUpscaleProviderNotConfiguredError }),
  };
}
