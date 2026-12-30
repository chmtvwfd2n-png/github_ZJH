import { z } from 'zod';

/**
 * 视频反推提示词工具（video-to-prompt）的前后端共享契约：
 * 复用目标、分析重点、固定占位计价与输入 Schema。
 * 当前为 Mock 演示流程：**不解析视频画面、音频或字幕内容**，仅根据视频文件信息与所选选项
 * 生成确定性的结构化提示词模板与分镜/节奏拆解，并输出带“演示结果”水印的结果卡片图片。
 */

export const VIDEO_TO_PROMPT_TOOL_KEY = 'video-to-prompt';

/** 复用目标：决定生成提示词模板的用途措辞 */
export const PROMPT_PURPOSES = [
  { value: 'text-to-video', label: '文生视频' },
  { value: 'image-to-video', label: '图生视频' },
  { value: 'remix', label: '混剪' },
] as const;

export type PromptPurpose = (typeof PROMPT_PURPOSES)[number]['value'];
export const PROMPT_PURPOSE_VALUES = PROMPT_PURPOSES.map((item) => item.value) as [PromptPurpose, ...PromptPurpose[]];

export function promptPurposeLabel(value: string | null | undefined): string {
  return PROMPT_PURPOSES.find((item) => item.value === value)?.label ?? '文生视频';
}

/** 分析重点：决定拆解内容的侧重点 */
export const PROMPT_FOCUSES = [
  { value: 'shot', label: '镜头与画面' },
  { value: 'rhythm', label: '节奏与剪辑' },
  { value: 'script', label: '口播文案' },
] as const;

export type PromptFocus = (typeof PROMPT_FOCUSES)[number]['value'];
export const PROMPT_FOCUS_VALUES = PROMPT_FOCUSES.map((item) => item.value) as [PromptFocus, ...PromptFocus[]];

export function promptFocusLabel(value: string | null | undefined): string {
  return PROMPT_FOCUSES.find((item) => item.value === value)?.label ?? '镜头与画面';
}

/** 服务端计价占位（不构成定价承诺）：视频反推提示词 15 点/次（固定） */
export const VIDEO_TO_PROMPT_COST = 15;

export const videoToPromptInputSchema = z
  .object({
    assetId: z.string().uuid('请选择要分析的视频'),
    purpose: z.enum(PROMPT_PURPOSE_VALUES, { errorMap: () => ({ message: '请选择有效的复用目标' }) }),
    focus: z.enum(PROMPT_FOCUS_VALUES, { errorMap: () => ({ message: '请选择有效的分析重点' }) }),
  })
  .strict();

export type VideoToPromptInput = z.infer<typeof videoToPromptInputSchema>;
