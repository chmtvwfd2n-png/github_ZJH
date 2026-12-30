import { z } from 'zod';

/**
 * 图片生成工具（文生图 / 图生图）的前后端共享契约：
 * 选项、输入 Schema 与服务端/客户端共用的常量。
 * 当前为 Mock 演示流程：结果为程序合成的示例图片，带“演示生成”水印与元数据，不代表真实 AI 生成。
 */

export const IMAGE_TOOL_KEYS = {
  TEXT_TO_IMAGE: 'text-to-image',
  IMAGE_TO_IMAGE: 'image-to-image',
} as const;

export const IMAGE_ASPECT_RATIOS = [
  { value: '1:1', label: '1:1 方图', width: 1024, height: 1024 },
  { value: '3:4', label: '3:4 竖版', width: 768, height: 1024 },
  { value: '4:3', label: '4:3 横版', width: 1024, height: 768 },
  { value: '16:9', label: '16:9 横版', width: 1280, height: 720 },
  { value: '9:16', label: '9:16 竖版', width: 720, height: 1280 },
] as const;

export type ImageAspectRatio = (typeof IMAGE_ASPECT_RATIOS)[number]['value'];

export const IMAGE_ASPECT_RATIO_VALUES = IMAGE_ASPECT_RATIOS.map((item) => item.value) as [
  ImageAspectRatio,
  ...ImageAspectRatio[],
];

export function imageAspectRatioSize(value: string): { width: number; height: number } {
  const found = IMAGE_ASPECT_RATIOS.find((item) => item.value === value);
  return found ? { width: found.width, height: found.height } : { width: 1024, height: 1024 };
}

export const IMAGE_STYLES = [
  { value: 'poster', label: '营销海报' },
  { value: 'minimal', label: '极简留白' },
  { value: 'ecommerce', label: '电商主图' },
  { value: 'guochao', label: '国潮' },
  { value: 'fresh', label: '清新自然' },
  { value: 'tech', label: '科技未来' },
] as const;

export type ImageStyle = (typeof IMAGE_STYLES)[number]['value'];

export const IMAGE_STYLE_VALUES = IMAGE_STYLES.map((item) => item.value) as [ImageStyle, ...ImageStyle[]];

export function imageStyleLabel(value: string): string {
  return IMAGE_STYLES.find((item) => item.value === value)?.label ?? '营销海报';
}

/** 参考图上传文件选择框提示（仅图片） */
export const IMAGE_UPLOAD_ACCEPT = 'image/jpeg,image/png,image/webp';

export const IMAGE_PROMPT_MAX_LENGTH = 500;
export const IMAGE_NEGATIVE_PROMPT_MAX_LENGTH = 300;
export const IMAGE_COUNT_OPTIONS = [1, 2, 3, 4] as const;
export const IMAGE_COUNT_MAX = 4;
export const IMAGE_STRENGTH_MIN = 0.05;
export const IMAGE_STRENGTH_MAX = 1;
export const IMAGE_STRENGTH_DEFAULT = 0.6;

/** 服务端计价占位（不构成定价承诺）：文生图 10 点/张，图生图 15 点/张 */
export const TEXT_TO_IMAGE_COST_PER_IMAGE = 10;
export const IMAGE_TO_IMAGE_COST = 15;

const promptSchema = z
  .string()
  .trim()
  .min(1, '请输入提示词')
  .max(IMAGE_PROMPT_MAX_LENGTH, `提示词最多 ${IMAGE_PROMPT_MAX_LENGTH} 个字符`);

const negativePromptSchema = z
  .string()
  .trim()
  .max(IMAGE_NEGATIVE_PROMPT_MAX_LENGTH, `负向提示词最多 ${IMAGE_NEGATIVE_PROMPT_MAX_LENGTH} 个字符`)
  .optional();

export const textToImageInputSchema = z
  .object({
    prompt: promptSchema,
    negativePrompt: negativePromptSchema,
    aspectRatio: z.enum(IMAGE_ASPECT_RATIO_VALUES, { errorMap: () => ({ message: '请选择有效的画面比例' }) }),
    style: z.enum(IMAGE_STYLE_VALUES, { errorMap: () => ({ message: '请选择有效的风格' }) }),
    count: z.number().int('生成数量必须是整数').min(1, '至少生成 1 张').max(IMAGE_COUNT_MAX, `一次最多生成 ${IMAGE_COUNT_MAX} 张`),
  })
  .strict();

export type TextToImageInput = z.infer<typeof textToImageInputSchema>;

export const imageToImageInputSchema = z
  .object({
    assetId: z.string().uuid('请选择参考图'),
    prompt: promptSchema,
    negativePrompt: negativePromptSchema,
    strength: z
      .number()
      .min(IMAGE_STRENGTH_MIN, `重绘强度不能低于 ${IMAGE_STRENGTH_MIN}`)
      .max(IMAGE_STRENGTH_MAX, `重绘强度不能高于 ${IMAGE_STRENGTH_MAX}`),
    style: z.enum(IMAGE_STYLE_VALUES, { errorMap: () => ({ message: '请选择有效的风格' }) }),
  })
  .strict();

export type ImageToImageInput = z.infer<typeof imageToImageInputSchema>;

/** 预估/提交时使用的输入 Schema（与工具 key 对应） */
export function imageToolInputSchema(toolKey: string): z.ZodTypeAny | null {
  if (toolKey === IMAGE_TOOL_KEYS.TEXT_TO_IMAGE) {
    return textToImageInputSchema;
  }
  if (toolKey === IMAGE_TOOL_KEYS.IMAGE_TO_IMAGE) {
    return imageToImageInputSchema;
  }
  return null;
}
