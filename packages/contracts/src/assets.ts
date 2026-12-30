import { z } from 'zod';

export const ASSET_KINDS = ['IMAGE', 'AUDIO', 'VIDEO'] as const;
export const assetKindSchema = z.enum(ASSET_KINDS);
export type AssetKind = z.infer<typeof assetKindSchema>;

export const ASSET_KIND_LABELS: Record<AssetKind, string> = {
  IMAGE: '图片',
  AUDIO: '音频',
  VIDEO: '视频',
};

export const ASSET_CATEGORIES = [
  { value: 'GENERAL', label: '通用' },
  { value: 'PRODUCT', label: '商品' },
  { value: 'PERSON', label: '人物/模特' },
  { value: 'BACKGROUND', label: '背景/场景' },
  { value: 'REFERENCE', label: '参考图' },
  { value: 'BGM', label: '音乐/音效' },
  { value: 'OTHER', label: '其他' },
] as const;

export type AssetCategory = (typeof ASSET_CATEGORIES)[number]['value'];

export const ASSET_CATEGORY_VALUES = ASSET_CATEGORIES.map((item) => item.value) as [
  AssetCategory,
  ...AssetCategory[],
];

export const assetCategorySchema = z.enum(ASSET_CATEGORY_VALUES);
export const assetSourceSchema = z.enum(['UPLOAD', 'GENERATION']);

export function assetCategoryLabel(value: string): string {
  return ASSET_CATEGORIES.find((item) => item.value === value)?.label ?? '其他';
}

/** 默认上传上限（字节）；服务端可通过环境变量调低或调高，实际以服务端校验为准。 */
export const ASSET_UPLOAD_LIMITS = {
  IMAGE: { maxBytes: 10 * 1024 * 1024, label: '10 MB' },
  AUDIO: { maxBytes: 20 * 1024 * 1024, label: '20 MB' },
  VIDEO: { maxBytes: 200 * 1024 * 1024, label: '200 MB' },
} as const;

export const DEFAULT_MAX_ASSETS_PER_WORKSPACE = 200;
export const MAX_TAGS_PER_ASSET = 10;
export const MAX_BATCH_ASSETS = 100;

/** 仅用于客户端文件选择框提示；服务端以魔数识别结果为准，不信任扩展名与 MIME。 */
export const ASSET_ACCEPT_ATTR = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  '.m4a',
  'video/mp4',
  'video/quicktime',
  'video/webm',
].join(',');

export const ASSET_FORMAT_HINT = '图片 JPG/PNG/WebP（≤10MB）、音频 MP3/WAV/OGG/M4A（≤20MB）、视频 MP4/MOV/WebM（≤200MB）';

export const tagSchema = z
  .string()
  .trim()
  .min(1, '标签不能为空')
  .max(16, '单个标签最多 16 个字符')
  .regex(/^[^,，;；]+$/u, '标签不能包含逗号或分号');

export const assetTagsSchema = z
  .array(tagSchema)
  .max(MAX_TAGS_PER_ASSET, `最多添加 ${MAX_TAGS_PER_ASSET} 个标签`);

export const assetSortSchema = z.enum(['newest', 'oldest', 'name', 'size']);
export type AssetSort = z.infer<typeof assetSortSchema>;

export const ASSET_SORT_OPTIONS: ReadonlyArray<{ value: AssetSort; label: string }> = [
  { value: 'newest', label: '最新上传' },
  { value: 'oldest', label: '最早上传' },
  { value: 'name', label: '按名称' },
  { value: 'size', label: '按大小' },
];

export const assetListQuerySchema = z.object({
  kind: assetKindSchema.optional(),
  category: assetCategorySchema.optional(),
  tag: z.string().trim().min(1).max(16).optional(),
  q: z.string().trim().max(80, '搜索关键词最多 80 个字符').optional(),
  source: assetSourceSchema.optional(),
  sort: assetSortSchema.default('newest'),
  cursor: z.string().uuid('分页游标无效').optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
});

export type AssetListQuery = z.infer<typeof assetListQuerySchema>;

export const assetUploadFieldsSchema = z.object({
  category: assetCategorySchema.optional(),
  tags: assetTagsSchema.optional(),
});

export type AssetUploadFields = z.infer<typeof assetUploadFieldsSchema>;

export const assetUrlsSchema = z.object({
  /** 同源短时签名地址（内联预览；本地适配器为 /api/v1/files/{token}） */
  content: z.string(),
  /** 图片缩略图签名地址；视频/音频为 null */
  thumbnail: z.string().nullable(),
  /** 下载签名地址（Content-Disposition: attachment） */
  download: z.string(),
});

export const assetSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  kind: assetKindSchema,
  name: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  durationMs: z.number().int().nullable(),
  category: assetCategorySchema,
  source: assetSourceSchema,
  tags: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
  urls: assetUrlsSchema,
});

export type AssetDto = z.infer<typeof assetSchema>;

export const assetListResponseSchema = z.object({
  items: z.array(assetSchema),
  nextCursor: z.string().nullable(),
  /** 当前工作空间全部未删除素材的标签集合，用于筛选下拉；不受当前筛选条件影响 */
  availableTags: z.array(z.string()),
});

export type AssetListResponse = z.infer<typeof assetListResponseSchema>;

export const assetUpdateSchema = z
  .object({
    name: z.string().trim().min(1, '请输入素材名称').max(120, '名称最多 120 个字符').optional(),
    category: assetCategorySchema.optional(),
    tags: assetTagsSchema.optional(),
  })
  .refine((value) => value.name !== undefined || value.category !== undefined || value.tags !== undefined, {
    message: '请至少修改一项内容',
  });

export type AssetUpdateInput = z.infer<typeof assetUpdateSchema>;

export const assetBatchDeleteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, '请选择要删除的素材').max(MAX_BATCH_ASSETS, `一次最多操作 ${MAX_BATCH_ASSETS} 个素材`),
});

export type AssetBatchDeleteInput = z.infer<typeof assetBatchDeleteSchema>;

export const assetBatchUpdateSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1, '请选择要编辑的素材').max(MAX_BATCH_ASSETS, `一次最多操作 ${MAX_BATCH_ASSETS} 个素材`),
    category: assetCategorySchema.optional(),
    addTags: assetTagsSchema.optional(),
    removeTags: z.array(tagSchema).max(MAX_TAGS_PER_ASSET).optional(),
  })
  .refine(
    (value) =>
      value.category !== undefined ||
      (value.addTags !== undefined && value.addTags.length > 0) ||
      (value.removeTags !== undefined && value.removeTags.length > 0),
    { message: '请至少选择一项批量修改内容' },
  );

export type AssetBatchUpdateInput = z.infer<typeof assetBatchUpdateSchema>;

export const assetBatchUpdateResponseSchema = z.object({
  updatedIds: z.array(z.string()),
});

export type AssetBatchUpdateResponse = z.infer<typeof assetBatchUpdateResponseSchema>;

export const assetDeleteResponseSchema = z.object({
  deleted: z.literal(true),
  id: z.string(),
});

export const assetBatchDeleteResponseSchema = z.object({
  deletedIds: z.array(z.string()),
});

export type AssetBatchDeleteResponse = z.infer<typeof assetBatchDeleteResponseSchema>;
