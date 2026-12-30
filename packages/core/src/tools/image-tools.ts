import {
  ERROR_CODES,
  IMAGE_TO_IMAGE_COST,
  IMAGE_TOOL_KEYS,
  TEXT_TO_IMAGE_COST_PER_IMAGE,
  imageToImageInputSchema,
  textToImageInputSchema,
  type EngineMode,
  type ImageToImageInput,
  type TextToImageInput,
} from '@mfaa/contracts';

import { AppError } from '../errors';
import type { GenerationTool } from '../tool.registry';

export const TEXT_TO_IMAGE_TOOL_KEY = IMAGE_TOOL_KEYS.TEXT_TO_IMAGE;
export const IMAGE_TO_IMAGE_TOOL_KEY = IMAGE_TOOL_KEYS.IMAGE_TO_IMAGE;

export const MOCK_IMAGE_PROVIDER_KEY = 'mock.image';
export const REAL_IMAGE_PROVIDER_KEY = 'real.image';

/** 真实图片供应商尚未接入时，明确返回 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费，也不编造接口。 */
export function realImageProviderNotConfiguredError(): AppError {
  return new AppError(
    ERROR_CODES.PROVIDER_NOT_CONFIGURED,
    503,
    '真实图片生成供应商尚未配置，当前无法提交任务；请使用模拟模式（PROVIDER_MODE=mock）或等待管理员完成供应商接入',
  );
}

function promptLength(prompt: string): number {
  return Array.from(prompt).length;
}

/** 文生图工具定义：文生图 10 点/张（占位价），结果带演示标识。 */
export function createTextToImageTool(mode: EngineMode): GenerationTool<TextToImageInput> {
  const mock = mode === 'mock';
  return {
    key: TEXT_TO_IMAGE_TOOL_KEY,
    displayName: '文生图',
    description: '输入提示词，选择画面比例、风格与生成数量，生成营销配图（当前为模拟演示）。',
    internal: false,
    providerKey: mock ? MOCK_IMAGE_PROVIDER_KEY : REAL_IMAGE_PROVIDER_KEY,
    providerMode: mock ? 'MOCK' : 'REAL',
    isDemo: mock,
    inputSchema: textToImageInputSchema,
    estimateCost: (input) => input.count * TEXT_TO_IMAGE_COST_PER_IMAGE,
    summarizeInput: (input) => ({
      promptLength: promptLength(input.prompt),
      hasNegativePrompt: Boolean(input.negativePrompt),
      aspectRatio: input.aspectRatio,
      style: input.style,
      count: input.count,
    }),
    ...(mock ? {} : { unavailable: realImageProviderNotConfiguredError }),
  };
}

/** 图生图工具定义：15 点/次（占位价）；参考图必须属于当前工作空间且为图片素材。 */
export function createImageToImageTool(mode: EngineMode): GenerationTool<ImageToImageInput> {
  const mock = mode === 'mock';
  return {
    key: IMAGE_TO_IMAGE_TOOL_KEY,
    displayName: '图生图',
    description: '上传参考图，按提示词与重绘强度生成新的营销图片（当前为模拟演示）。',
    internal: false,
    providerKey: mock ? MOCK_IMAGE_PROVIDER_KEY : REAL_IMAGE_PROVIDER_KEY,
    providerMode: mock ? 'MOCK' : 'REAL',
    isDemo: mock,
    inputSchema: imageToImageInputSchema,
    estimateCost: () => IMAGE_TO_IMAGE_COST,
    summarizeInput: (input) => ({
      promptLength: promptLength(input.prompt),
      hasNegativePrompt: Boolean(input.negativePrompt),
      assetId: input.assetId,
      strength: input.strength,
      style: input.style,
    }),
    validateInput: async (input, context) => {
      const asset = await context.db.asset.findFirst({
        where: { id: input.assetId, workspaceId: context.workspaceId, deletedAt: null, kind: 'IMAGE' },
        select: { id: true },
      });
      if (!asset) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, '参考图不存在或不属于当前工作空间', [
          { path: 'assetId', message: '参考图不存在或不属于当前工作空间' },
        ]);
      }
    },
    ...(mock ? {} : { unavailable: realImageProviderNotConfiguredError }),
  };
}
