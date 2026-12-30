import {
  ERROR_CODES,
  IMAGE_TO_VIDEO_TOOL_KEY,
  TEXT_TO_VIDEO_TOOL_KEY,
  imageToVideoCost,
  imageToVideoInputSchema,
  textToVideoCost,
  textToVideoInputSchema,
  type EngineMode,
  type ImageToVideoInput,
  type TextToVideoInput,
} from '@mfaa/contracts';

import { AppError } from '../errors';
import type { GenerationTool } from '../tool.registry';

export { IMAGE_TO_VIDEO_TOOL_KEY, TEXT_TO_VIDEO_TOOL_KEY };

export const MOCK_VIDEO_PROVIDER_KEY = 'mock.video';
export const REAL_VIDEO_PROVIDER_KEY = 'real.video';

/** 真实视频供应商尚未接入时，明确返回 PROVIDER_NOT_CONFIGURED，不创建任务、不扣费，也不编造接口。 */
export function realVideoProviderNotConfiguredError(): AppError {
  return new AppError(
    ERROR_CODES.PROVIDER_NOT_CONFIGURED,
    503,
    '真实视频生成供应商尚未配置，当前无法提交任务；请使用模拟模式（PROVIDER_MODE=mock）或等待管理员完成供应商接入',
  );
}

/**
 * 文生视频工具定义：按视频时长 10 点/秒（占位价：4/6/8 秒 = 40/60/80 点）；
 * 结果带演示标识（本地合成的动态图形与文字排版示意视频，不是真实 AI 视频）。
 */
export function createTextToVideoTool(mode: EngineMode): GenerationTool<TextToVideoInput> {
  const mock = mode === 'mock';
  return {
    key: TEXT_TO_VIDEO_TOOL_KEY,
    displayName: '文生视频',
    description: '输入画面描述，选择风格、比例与时长，生成营销短视频（当前为模拟演示）。',
    internal: false,
    providerKey: mock ? MOCK_VIDEO_PROVIDER_KEY : REAL_VIDEO_PROVIDER_KEY,
    providerMode: mock ? 'MOCK' : 'REAL',
    isDemo: mock,
    inputSchema: textToVideoInputSchema,
    estimateCost: (input) => textToVideoCost(input.durationSeconds),
    summarizeInput: (input) => ({
      promptLength: Array.from(input.prompt).length,
      hasCaption: Boolean(input.caption),
      ...(input.caption ? { captionLength: Array.from(input.caption).length } : {}),
      style: input.style,
      aspectRatio: input.aspectRatio,
      durationSeconds: input.durationSeconds,
    }),
    ...(mock ? {} : { unavailable: realVideoProviderNotConfiguredError }),
  };
}

/**
 * 图生视频工具定义：按视频时长 15 点/秒（占位价：4/6/8 秒 = 60/90/120 点）；
 * 参考图必须属于当前工作空间、未删除且为图片素材（否则 400 VALIDATION_ERROR，不创建任务、不扣费）。
 */
export function createImageToVideoTool(mode: EngineMode): GenerationTool<ImageToVideoInput> {
  const mock = mode === 'mock';
  return {
    key: IMAGE_TO_VIDEO_TOOL_KEY,
    displayName: '图生视频',
    description: '上传参考图，设置运动幅度、字幕与时长，让静态图片动起来生成营销短视频（当前为模拟演示）。',
    internal: false,
    providerKey: mock ? MOCK_VIDEO_PROVIDER_KEY : REAL_VIDEO_PROVIDER_KEY,
    providerMode: mock ? 'MOCK' : 'REAL',
    isDemo: mock,
    inputSchema: imageToVideoInputSchema,
    estimateCost: (input) => imageToVideoCost(input.durationSeconds),
    summarizeInput: (input) => ({
      promptLength: Array.from(input.prompt).length,
      hasCaption: Boolean(input.caption),
      ...(input.caption ? { captionLength: Array.from(input.caption).length } : {}),
      assetId: input.assetId,
      motion: input.motion,
      style: input.style,
      aspectRatio: input.aspectRatio,
      durationSeconds: input.durationSeconds,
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
    ...(mock ? {} : { unavailable: realVideoProviderNotConfiguredError }),
  };
}
