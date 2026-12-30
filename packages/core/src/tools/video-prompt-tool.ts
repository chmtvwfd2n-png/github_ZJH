import {
  ERROR_CODES,
  VIDEO_TO_PROMPT_COST,
  VIDEO_TO_PROMPT_TOOL_KEY,
  videoToPromptInputSchema,
  type EngineMode,
  type VideoToPromptInput,
} from '@mfaa/contracts';

import { AppError } from '../errors';
import type { GenerationTool } from '../tool.registry';

export { VIDEO_TO_PROMPT_TOOL_KEY };

export const MOCK_VIDEO_PROMPT_PROVIDER_KEY = 'mock.video-prompt';
export const REAL_VIDEO_PROMPT_PROVIDER_KEY = 'real.video-prompt';

/** 真实视频反推提示词供应商尚未接入时，明确返回 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费，也不编造接口。 */
export function realVideoPromptProviderNotConfiguredError(): AppError {
  return new AppError(
    ERROR_CODES.PROVIDER_NOT_CONFIGURED,
    503,
    '真实视频反推提示词供应商尚未配置，当前无法提交任务；请使用模拟模式（PROVIDER_MODE=mock）或等待管理员完成供应商接入',
  );
}

/**
 * 视频反推提示词工具定义：固定 15 点/次（占位价）；
 * 要分析的视频必须属于当前工作空间、未删除且为视频素材（否则 400 VALIDATION_ERROR，不创建任务、不扣费）。
 * 结果为模拟的结构化提示词模板（textContent）与结果卡片图片（带演示标识；不解析视频内容）。
 */
export function createVideoToPromptTool(mode: EngineMode): GenerationTool<VideoToPromptInput> {
  const mock = mode === 'mock';
  return {
    key: VIDEO_TO_PROMPT_TOOL_KEY,
    displayName: '视频反推提示词',
    description: '选择视频素材与复用目标/分析重点，生成结构化的提示词模板与拆解卡片（当前为模拟演示，不解析视频内容）。',
    internal: false,
    providerKey: mock ? MOCK_VIDEO_PROMPT_PROVIDER_KEY : REAL_VIDEO_PROMPT_PROVIDER_KEY,
    providerMode: mock ? 'MOCK' : 'REAL',
    isDemo: mock,
    inputSchema: videoToPromptInputSchema,
    estimateCost: () => VIDEO_TO_PROMPT_COST,
    summarizeInput: (input) => ({
      assetId: input.assetId,
      purpose: input.purpose,
      focus: input.focus,
    }),
    validateInput: async (input, context) => {
      const asset = await context.db.asset.findFirst({
        where: { id: input.assetId, workspaceId: context.workspaceId, deletedAt: null, kind: 'VIDEO' },
        select: { id: true },
      });
      if (!asset) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, '视频不存在或不属于当前工作空间', [
          { path: 'assetId', message: '视频不存在或不属于当前工作空间' },
        ]);
      }
    },
    ...(mock ? {} : { unavailable: realVideoPromptProviderNotConfiguredError }),
  };
}
