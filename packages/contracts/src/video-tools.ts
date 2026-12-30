import { z } from 'zod';

/**
 * 视频生成工具（文生视频 text-to-video、图生视频 image-to-video）的前后端共享契约：
 * 风格与画面比例选项、时长档位、运动幅度、按秒计价（占位价格）与输入 Schema。
 * 当前为 Mock 演示流程：结果为本地程序合成的动态图形/参考图运动与文字排版示意视频，
 * 带“演示结果”水印与元数据，不是真实 AI 视频生成。
 */

export const TEXT_TO_VIDEO_TOOL_KEY = 'text-to-video';
export const IMAGE_TO_VIDEO_TOOL_KEY = 'image-to-video';

/** 视频风格（决定 Mock 演示视频的配色与动态图形；均为抽象图形示意，不解析画面语义） */
export const VIDEO_STYLES = [
  { value: 'product', label: '产品展示', colors: { from: '#4338CA', to: '#7C3AED' } },
  { value: 'store', label: '门店探店', colors: { from: '#B45309', to: '#EA580C' } },
  { value: 'festival', label: '节日促销', colors: { from: '#7F1D1D', to: '#D97706' } },
  { value: 'brand', label: '品牌宣传', colors: { from: '#0F172A', to: '#1D4ED8' } },
  { value: 'tech', label: '科技感', colors: { from: '#0F172A', to: '#0284C7' } },
  { value: 'fresh', label: '清新生活', colors: { from: '#047857', to: '#0E7490' } },
] as const;

export type VideoStyle = (typeof VIDEO_STYLES)[number]['value'];
export type VideoStyleDefinition = (typeof VIDEO_STYLES)[number];

export const VIDEO_STYLE_VALUES = VIDEO_STYLES.map((item) => item.value) as [VideoStyle, ...VideoStyle[]];

export function getVideoStyle(value: string | null | undefined): VideoStyleDefinition | undefined {
  return VIDEO_STYLES.find((item) => item.value === value);
}

export function videoStyleLabel(value: string | null | undefined): string {
  return getVideoStyle(value)?.label ?? '产品展示';
}

/** 画面比例；宽高为 Mock 演示视频的输出尺寸（保证本地合成速度与浏览器兼容性） */
export const VIDEO_ASPECT_RATIOS = [
  { value: '9:16', label: '9:16 竖屏（抖音 / 视频号）', width: 540, height: 960 },
  { value: '16:9', label: '16:9 横屏（官网 / B站）', width: 960, height: 540 },
  { value: '1:1', label: '1:1 方屏（朋友圈 / 信息流）', width: 640, height: 640 },
] as const;

export type VideoAspectRatio = (typeof VIDEO_ASPECT_RATIOS)[number]['value'];

export const VIDEO_ASPECT_RATIO_VALUES = VIDEO_ASPECT_RATIOS.map((item) => item.value) as [
  VideoAspectRatio,
  ...VideoAspectRatio[],
];

export function videoAspectRatioSize(value: string): { width: number; height: number } {
  const found = VIDEO_ASPECT_RATIOS.find((item) => item.value === value);
  return found ? { width: found.width, height: found.height } : { width: 960, height: 540 };
}

export function videoAspectRatioLabel(value: string): string {
  return VIDEO_ASPECT_RATIOS.find((item) => item.value === value)?.label ?? value;
}

/** 视频时长档位（秒） */
export const VIDEO_DURATION_OPTIONS = [4, 6, 8] as const;
export type VideoDurationSeconds = (typeof VIDEO_DURATION_OPTIONS)[number];
export const VIDEO_DURATION_VALUES = VIDEO_DURATION_OPTIONS as unknown as [VideoDurationSeconds, ...VideoDurationSeconds[]];
export const VIDEO_DEFAULT_DURATION_SECONDS: VideoDurationSeconds = 6;

export const VIDEO_PROMPT_MAX_LENGTH = 300;
export const VIDEO_CAPTION_MAX_LENGTH = 40;

/** 图生视频运动幅度：控制参考图镜头运动（缩放/平移）的幅度，默认 0.6 */
export const VIDEO_MOTION_MIN = 0.1;
export const VIDEO_MOTION_MAX = 1;
export const VIDEO_MOTION_DEFAULT = 0.6;

/** 服务端计价占位（不构成定价承诺）：文生视频 10 点/秒（4/6/8 秒 = 40/60/80 点），图生视频 15 点/秒（60/90/120 点） */
export const TEXT_TO_VIDEO_COST_PER_SECOND = 10;
export const IMAGE_TO_VIDEO_COST_PER_SECOND = 15;

export function textToVideoCost(durationSeconds: number): number {
  return Math.max(0, Math.round(durationSeconds)) * TEXT_TO_VIDEO_COST_PER_SECOND;
}

export function imageToVideoCost(durationSeconds: number): number {
  return Math.max(0, Math.round(durationSeconds)) * IMAGE_TO_VIDEO_COST_PER_SECOND;
}

const promptSchema = z
  .string()
  .trim()
  .min(1, '请输入画面描述')
  .max(VIDEO_PROMPT_MAX_LENGTH, `画面描述最多 ${VIDEO_PROMPT_MAX_LENGTH} 个字符`);

const captionSchema = z
  .string()
  .trim()
  .max(VIDEO_CAPTION_MAX_LENGTH, `画面字幕最多 ${VIDEO_CAPTION_MAX_LENGTH} 个字符`)
  .optional();

const videoStyleSchema = z.enum(VIDEO_STYLE_VALUES, { errorMap: () => ({ message: '请选择有效的视频风格' }) });
const videoAspectRatioSchema = z.enum(VIDEO_ASPECT_RATIO_VALUES, {
  errorMap: () => ({ message: '请选择有效的画面比例' }),
});
const videoDurationSchema = z.union([z.literal(4), z.literal(6), z.literal(8)], {
  errorMap: () => ({ message: '请选择有效的视频时长' }),
});

export const textToVideoInputSchema = z
  .object({
    prompt: promptSchema,
    caption: captionSchema,
    style: videoStyleSchema,
    aspectRatio: videoAspectRatioSchema,
    durationSeconds: videoDurationSchema,
  })
  .strict();

export type TextToVideoInput = z.infer<typeof textToVideoInputSchema>;

export const imageToVideoInputSchema = z
  .object({
    assetId: z.string().uuid('请选择参考图'),
    prompt: promptSchema,
    caption: captionSchema,
    motion: z
      .number({ invalid_type_error: '运动幅度必须是数字' })
      .min(VIDEO_MOTION_MIN, `运动幅度不能低于 ${VIDEO_MOTION_MIN}`)
      .max(VIDEO_MOTION_MAX, `运动幅度不能高于 ${VIDEO_MOTION_MAX}`),
    style: videoStyleSchema,
    aspectRatio: videoAspectRatioSchema,
    durationSeconds: videoDurationSchema,
  })
  .strict();

export type ImageToVideoInput = z.infer<typeof imageToVideoInputSchema>;
