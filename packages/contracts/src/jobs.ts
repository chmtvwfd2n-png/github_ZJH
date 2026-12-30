import { z } from 'zod';

/** 生成任务状态机：queued → running → succeeded / failed；queued 或 running 可 → cancelled。终态不可再迁移。 */
export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export const jobStatusSchema = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export const TERMINAL_JOB_STATUSES: readonly JobStatus[] = ['succeeded', 'failed', 'cancelled'];

export function isTerminalJobStatus(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled';
}

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  queued: '排队中',
  running: '处理中',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

export function jobStatusLabel(status: string): string {
  return JOB_STATUS_LABELS[status as JobStatus] ?? status;
}

/** 列表筛选：all 全部、active 进行中（queued + running） */
export const JOB_FILTER_VALUES = ['all', 'active', 'succeeded', 'failed', 'cancelled'] as const;
export const jobFilterSchema = z.enum(JOB_FILTER_VALUES);
export type JobFilter = z.infer<typeof jobFilterSchema>;

export const JOB_FILTER_LABELS: Record<JobFilter, string> = {
  all: '全部',
  active: '进行中',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

const toolKeySchema = z.string().trim().min(1, '缺少工具标识').max(64, '工具标识过长');
const clientRequestIdSchema = z.string().trim().uuid('clientRequestId 必须是有效的 UUID');

export const jobCreateSchema = z.object({
  toolKey: toolKeySchema,
  input: z.unknown(),
  clientRequestId: clientRequestIdSchema,
  /** 重新生成/重试：指向旧任务（可选）；旧任务必须已结束（终态） */
  retryOfJobId: z.string().uuid('retryOfJobId 必须是有效的 UUID').optional(),
});
export type JobCreateInput = z.infer<typeof jobCreateSchema>;

export const jobEstimateSchema = z.object({
  toolKey: toolKeySchema,
  input: z.unknown(),
});
export type JobEstimateInput = z.infer<typeof jobEstimateSchema>;

export const jobRetrySchema = z.object({
  clientRequestId: clientRequestIdSchema,
});
export type JobRetryInput = z.infer<typeof jobRetrySchema>;

export const jobListQuerySchema = z.object({
  status: jobFilterSchema.default('all'),
  toolKey: z.string().trim().min(1).max(64).optional(),
  cursor: z.string().uuid('分页游标无效').optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type JobListQuery = z.infer<typeof jobListQuerySchema>;

export const jobEstimateResponseSchema = z.object({
  toolKey: z.string(),
  toolName: z.string(),
  costCredits: z.number().int().nonnegative(),
  availableCredits: z.number().int().nonnegative(),
  sufficient: z.boolean(),
  isDemo: z.boolean(),
});
export type JobEstimateResponse = z.infer<typeof jobEstimateResponseSchema>;

export const jobProviderModeSchema = z.enum(['MOCK', 'REAL']);

export const jobResultSchema = z.object({
  id: z.string(),
  sortIndex: z.number().int().nonnegative(),
  resultType: z.string(),
  mimeType: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  durationMs: z.number().int().nullable(),
  textContent: z.string().nullable(),
  /** 模拟/演示结果必须为 true，界面需展示“演示生成”水印/标识 */
  isDemo: z.boolean(),
  savedAssetId: z.string().nullable(),
  savedWorkId: z.string().nullable(),
  /** 结果元数据（脱敏，如 { mock: true, watermark: true, style, aspectRatio, seed }） */
  meta: z.unknown().nullable(),
  urls: z.object({
    /** 同源短时签名地址（内联预览） */
    content: z.string(),
    thumbnail: z.string().nullable(),
    download: z.string(),
  }),
  createdAt: z.string(),
});
export type JobResultDto = z.infer<typeof jobResultSchema>;

export const jobSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  toolKey: z.string(),
  toolName: z.string(),
  status: jobStatusSchema,
  progress: z.number().int().min(0).max(100),
  /** 模拟/演示任务必须为 true，界面需展示“演示/模拟生成”标识 */
  isDemo: z.boolean(),
  providerMode: jobProviderModeSchema,
  costCredits: z.number().int().nonnegative(),
  /** 是否已退回额度（失败/取消/入队失败时恰好退回一次） */
  refunded: z.boolean(),
  attempts: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  retryOfJobId: z.string().nullable(),
  /** 脱敏后的输入摘要（不含提示词等原文），用于任务列表展示 */
  inputSummary: z.record(z.string(), z.unknown()).nullable(),
  /** 任务结果列表（列表与详情均返回，按 sortIndex 升序） */
  results: z.array(jobResultSchema),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type JobDto = z.infer<typeof jobSchema>;

/** 任务详情：仅任务所属工作空间成员可见，额外返回原始输入（用于复制提示词与重新生成） */
export const jobDetailSchema = jobSchema.extend({
  input: z.unknown(),
});
export type JobDetailDto = z.infer<typeof jobDetailSchema>;

export const JOB_RESULT_TARGETS = ['ASSET', 'WORK'] as const;
export const jobResultTargetSchema = z.enum(JOB_RESULT_TARGETS);
export type JobResultTarget = z.infer<typeof jobResultTargetSchema>;

export const jobResultSaveSchema = z.object({
  targets: z
    .array(jobResultTargetSchema)
    .min(1, '请选择保存目标')
    .max(2, '最多选择两个保存目标')
    .transform((values) => [...new Set(values)]),
});
export type JobResultSaveInput = z.infer<typeof jobResultSaveSchema>;

export const jobResultSaveResponseSchema = z.object({
  resultId: z.string(),
  savedAssetId: z.string().nullable(),
  savedWorkId: z.string().nullable(),
});
export type JobResultSaveResponse = z.infer<typeof jobResultSaveResponseSchema>;

export const jobListResponseSchema = z.object({
  items: z.array(jobSchema),
  nextCursor: z.string().nullable(),
});
export type JobListResponse = z.infer<typeof jobListResponseSchema>;

export const jobEventSchema = z.object({
  id: z.string(),
  status: z.string(),
  progress: z.number().int().min(0).max(100).nullable(),
  message: z.string().nullable(),
  meta: z.unknown().nullable(),
  createdAt: z.string(),
});
export type JobEventDto = z.infer<typeof jobEventSchema>;

export const jobEventsResponseSchema = z.object({
  items: z.array(jobEventSchema),
});
export type JobEventsResponse = z.infer<typeof jobEventsResponseSchema>;
