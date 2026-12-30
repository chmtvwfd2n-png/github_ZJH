import { z } from 'zod';

import { VIDEO_ASPECT_RATIO_VALUES, VIDEO_CAPTION_MAX_LENGTH } from './video-tools';

/**
 * 混剪工具（remix）的前后端共享契约：
 * 多素材（2–6 个图片/视频，按选择顺序成片）、画面比例、总时长、转场方式、可选字幕与按秒计价（占位价格）。
 * 当前为 Mock 演示流程：结果为本地程序合成的演示视频（图片素材做镜头缩放/平移示意，
 * 视频素材仅显示占位卡、不解析/不剪辑真实视频画面；无音轨），带“演示结果”水印与元数据，
 * 不是真实剪辑成片。
 */

export const REMIX_TOOL_KEY = 'remix';

/** 一次性混剪可选择的素材数量范围（按选择顺序依次成为片段） */
export const REMIX_MIN_ASSETS = 2;
export const REMIX_MAX_ASSETS = 6;

/** 转场方式：cut = 硬切；fade = 叠化（相邻片段首尾短暂交叉淡化） */
export const REMIX_TRANSITIONS = [
  { value: 'cut', label: '硬切' },
  { value: 'fade', label: '淡入淡出（叠化）' },
] as const;

export type RemixTransition = (typeof REMIX_TRANSITIONS)[number]['value'];
export const REMIX_TRANSITION_VALUES = REMIX_TRANSITIONS.map((item) => item.value) as [
  RemixTransition,
  ...RemixTransition[],
];
export const REMIX_DEFAULT_TRANSITION: RemixTransition = 'cut';

export function remixTransitionLabel(value: string | null | undefined): string {
  return REMIX_TRANSITIONS.find((item) => item.value === value)?.label ?? '硬切';
}

/** 混剪总时长档位（秒）——与文生视频/图生视频共用 4 / 6 / 8 秒；按片段均分（余数帧分给靠前的片段） */
export const REMIX_DURATION_OPTIONS = [4, 6, 8] as const;
export type RemixDurationSeconds = (typeof REMIX_DURATION_OPTIONS)[number];
export const REMIX_DURATION_VALUES = REMIX_DURATION_OPTIONS as unknown as [
  RemixDurationSeconds,
  ...RemixDurationSeconds[],
];
export const REMIX_DEFAULT_DURATION_SECONDS: RemixDurationSeconds = 6;

/** 服务端计价占位（不构成定价承诺）：混剪 12 点/秒（4/6/8 秒 = 48/72/96 点） */
export const REMIX_COST_PER_SECOND = 12;

export function remixCost(durationSeconds: number): number {
  return Math.max(0, Math.round(durationSeconds)) * REMIX_COST_PER_SECOND;
}

const assetIdSchema = z.string().uuid('素材标识无效');

export const remixInputSchema = z
  .object({
    assetIds: z
      .array(assetIdSchema, { invalid_type_error: '请选择素材', required_error: '请选择素材' })
      .min(REMIX_MIN_ASSETS, `请至少选择 ${REMIX_MIN_ASSETS} 个素材`)
      .max(REMIX_MAX_ASSETS, `最多选择 ${REMIX_MAX_ASSETS} 个素材`)
      .refine((ids) => new Set(ids).size === ids.length, { message: '素材不能重复选择' }),
    aspectRatio: z.enum(VIDEO_ASPECT_RATIO_VALUES, {
      errorMap: () => ({ message: '请选择有效的画面比例' }),
    }),
    durationSeconds: z.union([z.literal(4), z.literal(6), z.literal(8)], {
      errorMap: () => ({ message: '请选择有效的视频时长' }),
    }),
    transition: z.enum(REMIX_TRANSITION_VALUES, {
      errorMap: () => ({ message: '请选择有效的转场方式' }),
    }),
    caption: z
      .string()
      .trim()
      .max(VIDEO_CAPTION_MAX_LENGTH, `画面字幕最多 ${VIDEO_CAPTION_MAX_LENGTH} 个字符`)
      .optional(),
  })
  .strict();

export type RemixInput = z.infer<typeof remixInputSchema>;

/** 将 totalFrames 帧尽量均分给 clipCount 个片段（靠前的片段分到余数帧）；每个片段至少 1 帧 */
export function splitRemixFrames(totalFrames: number, clipCount: number): number[] {
  const count = Math.max(1, Math.floor(clipCount));
  const total = Math.max(count, Math.floor(totalFrames));
  const base = Math.floor(total / count);
  const remainder = total % count;
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}
