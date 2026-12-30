import { z } from 'zod';

import { planSchema, workspaceSummarySchema } from './auth';

export const workspaceCreateSchema = z.object({
  name: z.string().trim().min(1, '请输入工作空间名称').max(40, '名称最多 40 个字符'),
});

export const workspaceUpdateSchema = workspaceCreateSchema;

export type WorkspaceCreateInput = z.infer<typeof workspaceCreateSchema>;
export type WorkspaceUpdateInput = z.infer<typeof workspaceUpdateSchema>;

export const workspaceDetailSchema = workspaceSummarySchema.extend({
  status: z.string(),
  subscription: z.object({
    id: z.string(),
    status: z.string(),
    periodStart: z.string(),
    periodEnd: z.string(),
  }),
});

export type WorkspaceDetailDto = z.infer<typeof workspaceDetailSchema>;

export const workspaceUsageSchema = z.object({
  creditsAvailable: z.number().int(),
  storageUsedBytes: z.number().int(),
  storageQuotaBytes: z.number().int(),
  storageQuotaMb: z.number().int(),
  assetCount: z.number().int(),
  workCount: z.number().int(),
  jobCount: z.number().int(),
});

export type WorkspaceUsageDto = z.infer<typeof workspaceUsageSchema>;

export const creditLedgerTypeSchema = z.enum(['GRANT', 'CONSUME', 'REFUND', 'ADJUST']);
export type CreditLedgerType = z.infer<typeof creditLedgerTypeSchema>;

export const ledgerEntrySchema = z.object({
  id: z.string(),
  type: creditLedgerTypeSchema,
  amount: z.number().int(),
  balanceAfter: z.number().int(),
  jobId: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
});

export type LedgerEntryDto = z.infer<typeof ledgerEntrySchema>;

export const ledgerListResponseSchema = z.object({
  items: z.array(ledgerEntrySchema),
  nextCursor: z.string().nullable(),
});

export type LedgerListResponse = z.infer<typeof ledgerListResponseSchema>;

export const ledgerQuerySchema = z.object({
  type: creditLedgerTypeSchema.optional(),
  cursor: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type LedgerQuery = z.infer<typeof ledgerQuerySchema>;

export const memberSchema = z.object({
  userId: z.string(),
  email: z.string(),
  nickname: z.string(),
  avatarKey: z.string().nullable(),
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER']),
  joinedAt: z.string(),
});

export const memberListResponseSchema = z.object({
  items: z.array(memberSchema),
});

export type MemberDto = z.infer<typeof memberSchema>;
export type MemberListResponse = z.infer<typeof memberListResponseSchema>;

export const subscriptionResponseSchema = z.object({
  subscription: z.object({
    id: z.string(),
    status: z.string(),
    periodStart: z.string(),
    periodEnd: z.string(),
    plan: planSchema,
  }),
  paymentEnabled: z.literal(false),
});

export type SubscriptionResponse = z.infer<typeof subscriptionResponseSchema>;

export const plansResponseSchema = z.object({
  items: z.array(planSchema),
  paymentEnabled: z.literal(false),
});

export type PlansResponse = z.infer<typeof plansResponseSchema>;
