import { z } from 'zod';

import { assetKindSchema } from './assets';

export const WORK_TITLE_MAX_LENGTH = 60;

export const workUrlsSchema = z.object({
  /** 短时签名地址（内联预览） */
  content: z.string(),
  thumbnail: z.string().nullable(),
  download: z.string(),
});
export type WorkUrlsDto = z.infer<typeof workUrlsSchema>;

export const workCoverSchema = z.object({
  assetId: z.string(),
  url: z.string(),
  thumbnailUrl: z.string().nullable(),
});
export type WorkCoverDto = z.infer<typeof workCoverSchema>;

export const workItemSchema = z.object({
  id: z.string(),
  assetId: z.string(),
  role: z.string(),
  sortIndex: z.number().int().nonnegative(),
  kind: assetKindSchema,
  name: z.string(),
  mimeType: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  urls: workUrlsSchema,
  createdAt: z.string(),
});
export type WorkItemDto = z.infer<typeof workItemSchema>;

export const workSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  title: z.string(),
  kind: assetKindSchema,
  /** 封面（取封面素材或首个未删除结果素材）；素材全部删除后为 null */
  cover: workCoverSchema.nullable(),
  sourceJobId: z.string().nullable(),
  sourceToolKey: z.string().nullable(),
  sourceToolName: z.string().nullable(),
  /** 来源任务为模拟/演示任务时为 true，界面需展示“演示”标识 */
  isDemo: z.boolean(),
  isFavorite: z.boolean(),
  /** 未删除的结果素材数量 */
  itemCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkDto = z.infer<typeof workSchema>;

export const workDetailSchema = workSchema.extend({
  items: z.array(workItemSchema),
});
export type WorkDetailDto = z.infer<typeof workDetailSchema>;

export const workListQuerySchema = z.object({
  kind: assetKindSchema.optional(),
  /** 仅看收藏：favorite=true；不传或 false 表示不过滤 */
  favorite: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  toolKey: z.string().trim().min(1).max(64).optional(),
  q: z.string().trim().max(80, '搜索关键词最多 80 个字符').optional(),
  cursor: z.string().uuid('分页游标无效').optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
});
export type WorkListQuery = z.infer<typeof workListQuerySchema>;

export const workListResponseSchema = z.object({
  items: z.array(workSchema),
  nextCursor: z.string().nullable(),
});
export type WorkListResponse = z.infer<typeof workListResponseSchema>;

export const workUpdateSchema = z
  .object({
    title: z.string().trim().min(1, '请输入作品名称').max(WORK_TITLE_MAX_LENGTH, `作品名称最多 ${WORK_TITLE_MAX_LENGTH} 个字符`).optional(),
    isFavorite: z.boolean().optional(),
  })
  .refine((value) => value.title !== undefined || value.isFavorite !== undefined, {
    message: '请至少修改一项内容',
  });
export type WorkUpdateInput = z.infer<typeof workUpdateSchema>;

export const workDeleteResponseSchema = z.object({
  deleted: z.literal(true),
  id: z.string(),
});
export type WorkDeleteResponse = z.infer<typeof workDeleteResponseSchema>;
