import { z } from 'zod';

import { avatarKeySchema, ACCOUNT_DELETE_CONFIRM_TEXT } from './account';

export const passwordSchema = z
  .string()
  .min(8, '密码至少 8 位')
  .max(72, '密码最多 72 位')
  .regex(/[A-Za-z]/, '密码需包含字母')
  .regex(/\d/, '密码需包含数字');

const emailSchema = z.string().trim().toLowerCase().min(1, '请输入邮箱').max(254, '邮箱过长').email('请输入有效的邮箱地址');

const nicknameSchema = z.string().trim().min(1, '请输入昵称').max(24, '昵称最多 24 个字符');

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  nickname: nicknameSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, '请输入密码').max(72, '密码最多 72 位'),
});

export const profileUpdateSchema = z
  .object({
    nickname: nicknameSchema.optional(),
    avatarKey: avatarKeySchema.nullable().optional(),
  })
  .refine((value) => value.nickname !== undefined || value.avatarKey !== undefined, {
    message: '请至少修改一项资料',
  });

export const accountDeleteSchema = z.object({
  password: z.string().min(1, '请输入当前密码').max(72, '密码过长'),
  confirm: z
    .string()
    .refine((value) => value === ACCOUNT_DELETE_CONFIRM_TEXT, `请输入“${ACCOUNT_DELETE_CONFIRM_TEXT}”以确认`),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
export type AccountDeleteInput = z.infer<typeof accountDeleteSchema>;

export const engineModeSchema = z.enum(['mock', 'real']);

export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  nickname: z.string(),
  avatarKey: avatarKeySchema.nullable(),
  role: z.string(),
  status: z.string(),
  createdAt: z.string(),
});

export const planSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  description: z.string(),
  priceCents: z.number().int(),
  monthlyCredits: z.number().int(),
  storageQuotaMb: z.number().int(),
  features: z.array(z.string()),
  isActive: z.boolean(),
  sortOrder: z.number().int(),
});

export const workspaceSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  ownerId: z.string(),
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER']),
  storageQuotaMb: z.number().int(),
  plan: planSchema,
  creditsAvailable: z.number().int(),
  createdAt: z.string(),
});

export const authMetaSchema = z.object({
  engineMode: engineModeSchema,
  demoMode: z.boolean(),
  queueDriver: z.string(),
  storageDriver: z.string(),
});

export const authMeResponseSchema = z.object({
  user: userSchema,
  workspaces: z.array(workspaceSummarySchema),
  currentWorkspaceId: z.string().nullable(),
  meta: authMetaSchema,
});

export type UserDto = z.infer<typeof userSchema>;
export type PlanDto = z.infer<typeof planSchema>;
export type WorkspaceSummaryDto = z.infer<typeof workspaceSummarySchema>;
export type AuthMetaDto = z.infer<typeof authMetaSchema>;
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;

export const sessionSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  userAgent: z.string().nullable(),
  isCurrent: z.boolean(),
});

export const sessionListResponseSchema = z.object({
  items: z.array(sessionSchema),
});

export type SessionDto = z.infer<typeof sessionSchema>;
export type SessionListResponse = z.infer<typeof sessionListResponseSchema>;

export const accountExportSchema = z.object({
  exportedAt: z.string(),
  formatVersion: z.literal(1),
  user: z.object({
    id: z.string(),
    email: z.string(),
    nickname: z.string(),
    avatarKey: z.string().nullable(),
    role: z.string(),
    createdAt: z.string(),
  }),
  workspaces: z.array(z.unknown()),
  memberships: z.array(z.unknown()),
  assets: z.array(z.unknown()),
  works: z.array(z.unknown()),
  jobs: z.array(z.unknown()),
  creditLedger: z.array(z.unknown()),
  consentRecords: z.array(z.unknown()),
  sessions: z.array(z.unknown()),
  note: z.string(),
});

export type AccountExport = z.infer<typeof accountExportSchema>;
