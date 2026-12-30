import { z } from 'zod';

/**
 * 高清修复工具（upscale）的前后端共享契约：
 * 放大倍数、锐化强度、按倍数计价（占位价格）、输出尺寸计算与输入 Schema。
 * 当前为 Mock 演示流程：由本地程序使用 Lanczos3 重采样放大并可选锐化（带“演示生成”水印与元数据），
 * **不是 AI 超分，不会补出真实细节**。
 */

export const UPSCALE_TOOL_KEY = 'upscale';

/** 放大倍数：2× / 4×（占位价格：2× = 10 点，4× = 20 点） */
export const UPSCALE_FACTORS = [2, 4] as const;
export type UpscaleFactor = (typeof UPSCALE_FACTORS)[number];
export const UPSCALE_FACTOR_VALUES = UPSCALE_FACTORS as unknown as [UpscaleFactor, UpscaleFactor];
export const UPSCALE_DEFAULT_FACTOR: UpscaleFactor = 2;

export const UPSCALE_COST_2X = 10;
export const UPSCALE_COST_4X = 20;

export function upscaleCost(factor: number): number {
  return factor >= 4 ? UPSCALE_COST_4X : UPSCALE_COST_2X;
}

/** 锐化强度（0–1，默认 0.5；0 表示只放大不锐化） */
export const UPSCALE_SHARPEN_MIN = 0;
export const UPSCALE_SHARPEN_MAX = 1;
export const UPSCALE_SHARPEN_STEP = 0.05;
export const UPSCALE_SHARPEN_DEFAULT = 0.5;

/** 输出长边上限：超过时等比缩小实际放大倍数（避免生成超大文件） */
export const UPSCALE_MAX_OUTPUT_EDGE = 4096;

export interface UpscaleTargetSize {
  width: number;
  height: number;
  /** 实际生效的缩放倍数（被长边上限截断时小于所选倍数） */
  scale: number;
  /** 是否因长边上限被截断 */
  capped: boolean;
}

/** 根据原图宽高与所选倍数计算输出尺寸；长边超过 UPSCALE_MAX_OUTPUT_EDGE 时等比缩小（前后端与 Provider 共用） */
export function upscaleTargetSize(sourceWidth: number, sourceHeight: number, factor: number): UpscaleTargetSize {
  const w = Math.max(1, Math.round(sourceWidth));
  const h = Math.max(1, Math.round(sourceHeight));
  const f = Math.max(1, factor);
  const longest = Math.max(w, h) * f;
  const scale = longest > UPSCALE_MAX_OUTPUT_EDGE ? UPSCALE_MAX_OUTPUT_EDGE / Math.max(w, h) : f;
  const roundedScale = Math.round(scale * 100) / 100;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale: roundedScale,
    capped: scale < f - 1e-9,
  };
}

export const upscaleInputSchema = z
  .object({
    assetId: z.string().uuid('请选择要修复的图片'),
    factor: z.union([z.literal(2), z.literal(4)], { errorMap: () => ({ message: '请选择有效的放大倍数' }) }),
    sharpen: z
      .number({ invalid_type_error: '锐化强度必须是数字' })
      .min(UPSCALE_SHARPEN_MIN, `锐化强度不能低于 ${UPSCALE_SHARPEN_MIN}`)
      .max(UPSCALE_SHARPEN_MAX, `锐化强度不能高于 ${UPSCALE_SHARPEN_MAX}`),
  })
  .strict();

export type UpscaleInput = z.infer<typeof upscaleInputSchema>;
