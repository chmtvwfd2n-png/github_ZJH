import { z } from 'zod';

/**
 * 数字人口播工具（avatar）的前后端共享契约：
 * 预设演示形象/音色、语速与画面比例选项、按文案长度计价、授权确认声明与输入 Schema。
 * 当前为 Mock 演示流程：结果由程序合成的示例视频（字幕排版示意），不包含真实口播语音与真实数字人口型，
 * 不开放上传真人肖像或声音克隆。
 */

export const AVATAR_TOOL_KEY = 'avatar';

/** 平台预设演示形象（均为原创虚拟角色，不对应任何真实人物） */
export const AVATAR_ROLES = [
  {
    id: 'xiaoya',
    name: '小雅',
    title: '亲和女主播',
    description: '亲切自然，适合美妆、食品与本地生活口播',
    colors: { from: '#4F46E5', to: '#8B5CF6' },
  },
  {
    id: 'aming',
    name: '阿明',
    title: '专业男主播',
    description: '沉稳清晰，适合数码、汽车与知识科普口播',
    colors: { from: '#0F172A', to: '#1D4ED8' },
  },
  {
    id: 'lele',
    name: '乐乐',
    title: '活力少女',
    description: '轻快活泼，适合零食、潮流与校园种草口播',
    colors: { from: '#DB2777', to: '#F59E0B' },
  },
  {
    id: 'chenlaoshi',
    name: '陈老师',
    title: '知性讲师',
    description: '端庄知性，适合课程、健康与企业服务口播',
    colors: { from: '#047857', to: '#0E7490' },
  },
] as const;

export type AvatarRole = (typeof AVATAR_ROLES)[number];
export type AvatarRoleId = AvatarRole['id'];

export const AVATAR_ROLE_VALUES = AVATAR_ROLES.map((role) => role.id) as [AvatarRoleId, ...AvatarRoleId[]];

export function getAvatarRole(roleId: string | null | undefined): AvatarRole | undefined {
  return AVATAR_ROLES.find((role) => role.id === roleId);
}

/** 预设演示音色（仅用于字幕/标签展示，不合成真实语音） */
export const AVATAR_VOICES = [
  { id: 'warm-female', name: '温和女声', description: '温柔亲切 · 演示音色' },
  { id: 'steady-male', name: '沉稳男声', description: '低沉清晰 · 演示音色' },
  { id: 'bright-female', name: '清亮女声', description: '明亮轻快 · 演示音色' },
  { id: 'magnetic-male', name: '磁性男声', description: '厚重温润 · 演示音色' },
] as const;

export type AvatarVoice = (typeof AVATAR_VOICES)[number];
export type AvatarVoiceId = AvatarVoice['id'];

export const AVATAR_VOICE_VALUES = AVATAR_VOICES.map((voice) => voice.id) as [AvatarVoiceId, ...AvatarVoiceId[]];

export function getAvatarVoice(voiceId: string | null | undefined): AvatarVoice | undefined {
  return AVATAR_VOICES.find((voice) => voice.id === voiceId);
}

/** 画面比例；宽高为 Mock 演示视频的输出尺寸（保证本地合成速度与浏览器兼容性） */
export const AVATAR_ASPECT_RATIOS = [
  { value: '9:16', label: '9:16 竖屏（抖音 / 视频号）', width: 540, height: 960 },
  { value: '16:9', label: '16:9 横屏（官网 / B站）', width: 960, height: 540 },
] as const;

export type AvatarAspectRatio = (typeof AVATAR_ASPECT_RATIOS)[number]['value'];

export const AVATAR_ASPECT_RATIO_VALUES = AVATAR_ASPECT_RATIOS.map((item) => item.value) as [
  AvatarAspectRatio,
  ...AvatarAspectRatio[],
];

export function avatarAspectRatioSize(value: string): { width: number; height: number } {
  const found = AVATAR_ASPECT_RATIOS.find((item) => item.value === value);
  return found ? { width: found.width, height: found.height } : { width: 540, height: 960 };
}

export function avatarAspectRatioLabel(value: string): string {
  return AVATAR_ASPECT_RATIOS.find((item) => item.value === value)?.label ?? value;
}

export const AVATAR_SCRIPT_MAX_LENGTH = 500;
export const AVATAR_SPEED_MIN = 0.8;
export const AVATAR_SPEED_MAX = 1.5;
export const AVATAR_SPEED_STEP = 0.1;
export const AVATAR_SPEED_DEFAULT = 1.0;

/** 服务端计价占位（不构成定价承诺）：数字人口播按文案长度 15 点 / 100 字（不足 100 字按 100 字计） */
export const AVATAR_COST_PER_100_CHARS = 15;

/** Mock 演示视频时长估算：按每秒 5 个字符 × 语速计算，并限制在 4–12 秒（与 MockAvatarProvider 保持一致） */
export const AVATAR_CHARS_PER_SECOND = 5;
export const AVATAR_MIN_DURATION_SECONDS = 4;
export const AVATAR_MAX_DURATION_SECONDS = 12;

export function avatarScriptLength(script: string): number {
  return Array.from(script.trim()).length;
}

/** 预计/实际演示视频时长（秒，整数）：按文案长度与语速计算并限制上下限 */
export function avatarDurationSeconds(script: string, speed: number): number {
  const chars = Math.max(1, avatarScriptLength(script));
  const safeSpeed = Number.isFinite(speed) ? Math.min(AVATAR_SPEED_MAX, Math.max(AVATAR_SPEED_MIN, speed)) : AVATAR_SPEED_DEFAULT;
  const raw = chars / (AVATAR_CHARS_PER_SECOND * safeSpeed);
  return Math.min(AVATAR_MAX_DURATION_SECONDS, Math.max(AVATAR_MIN_DURATION_SECONDS, Math.ceil(raw)));
}

export function avatarEstimatedDurationMs(script: string, speed: number): number {
  return avatarDurationSeconds(script, speed) * 1000;
}

export function avatarCostForScript(script: string): number {
  const chars = Math.max(1, avatarScriptLength(script));
  return Math.ceil(chars / 100) * AVATAR_COST_PER_100_CHARS;
}

/** 授权确认：类型、文档版本与声明条款（只追加写入 ConsentRecord，带版本与哈希） */
export const AVATAR_CONSENT_TYPE = 'AVATAR_DIGITAL_HUMAN_AUTHORIZATION';
export const AVATAR_CONSENT_VERSION = 'v1';
export const AVATAR_CONSENT_CLAUSES = [
  '本次创作仅使用平台提供的预设演示形象与演示音色，不上传任何真人肖像，也不克隆任何人的声音。',
  '我保证口播文案内容合法，不侵犯他人的肖像权、声音权益、名誉权、知识产权或其他合法权益。',
  '我不会将生成内容用于冒充他人、虚假宣传、误导公众或任何违法违规用途。',
  '我知悉当前结果为 Mock 演示视频（程序合成的字幕排版示意），不包含真实口播语音与真实数字人，不代表真实 AI 生成效果，并会按平台规则对演示内容进行显著标识。',
] as const;
export const AVATAR_CONSENT_STATEMENT = AVATAR_CONSENT_CLAUSES.map((clause, index) => `${index + 1}. ${clause}`).join('\n');

const scriptSchema = z
  .string()
  .trim()
  .min(1, '请输入口播文案')
  .max(AVATAR_SCRIPT_MAX_LENGTH, `口播文案最多 ${AVATAR_SCRIPT_MAX_LENGTH} 个字符`);

export const avatarInputSchema = z
  .object({
    roleId: z.enum(AVATAR_ROLE_VALUES, { errorMap: () => ({ message: '请选择有效的演示形象' }) }),
    voiceId: z.enum(AVATAR_VOICE_VALUES, { errorMap: () => ({ message: '请选择有效的演示音色' }) }),
    script: scriptSchema,
    speed: z
      .number({ invalid_type_error: '语速必须是数字' })
      .min(AVATAR_SPEED_MIN, `语速不能低于 ${AVATAR_SPEED_MIN}`)
      .max(AVATAR_SPEED_MAX, `语速不能高于 ${AVATAR_SPEED_MAX}`),
    aspectRatio: z.enum(AVATAR_ASPECT_RATIO_VALUES, { errorMap: () => ({ message: '请选择有效的画面比例' }) }),
    consentConfirmed: z.literal(true, { errorMap: () => ({ message: '请先阅读并勾选授权确认' }) }),
  })
  .strict();

export type AvatarInput = z.infer<typeof avatarInputSchema>;
