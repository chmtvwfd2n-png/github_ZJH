import { z } from 'zod';

/**
 * 原创预设头像：由前端渲染为渐变色圆角头像，不依赖任何外部图片或第三方品牌素材。
 * P0 阶段头像为预设选择（非上传），后续素材库阶段再评估自定义头像上传。
 */
export const AVATARS = [
  { key: 'indigo', label: '靛蓝', from: '#4F46E5', to: '#8B5CF6' },
  { key: 'violet', label: '紫藤', from: '#7C3AED', to: '#C084FC' },
  { key: 'ocean', label: '海蓝', from: '#2563EB', to: '#38BDF8' },
  { key: 'teal', label: '青屿', from: '#0D9488', to: '#5EEAD4' },
  { key: 'forest', label: '松林', from: '#15803D', to: '#86EFAC' },
  { key: 'sunset', label: '落日', from: '#EA580C', to: '#FBBF24' },
  { key: 'rose', label: '蔷薇', from: '#DB2777', to: '#FDA4AF' },
  { key: 'slate', label: '石墨', from: '#334155', to: '#94A3B8' },
] as const;

export type AvatarDefinition = (typeof AVATARS)[number];
export type AvatarKey = AvatarDefinition['key'];

export const AVATAR_KEYS = AVATARS.map((avatar) => avatar.key) as [AvatarKey, ...AvatarKey[]];

export const avatarKeySchema = z.enum(AVATAR_KEYS);

/**
 * 演示账号标识（seed 写入；仅 DEMO_MODE=true 时可一键登录，登录入口明确标注为演示）。
 * 密码只保存在服务端 seed 脚本与 README 中，不进入前端契约包。
 */
export const DEMO_ACCOUNT = {
  email: 'demo@mfaa.local',
  nickname: '演示用户',
  workspaceName: '演示工作空间',
} as const;

export const ACCOUNT_DELETE_CONFIRM_TEXT = '注销账户';

/** 协议与授权文本版本：占位版本号，正式上线前替换为经法务确认的版本 */
export const LEGAL_VERSIONS = {
  terms: '2026-12-draft',
  privacy: '2026-12-draft',
} as const;

export const PRODUCT = {
  name: 'AI 创作工坊',
  mobileProductName: 'AI 创作工作台',
  slogan: '把想法，变成精彩内容',
} as const;

export type EngineMode = 'mock' | 'real';

export function getAvatar(avatarKey: string | null | undefined): AvatarDefinition {
  return AVATARS.find((avatar) => avatar.key === avatarKey) ?? AVATARS[0];
}
