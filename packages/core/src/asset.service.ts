import { randomUUID } from 'node:crypto';

import {
  ASSET_KIND_LABELS,
  ERROR_CODES,
  MAX_TAGS_PER_ASSET,
  assetCategorySchema,
  assetKindSchema,
  assetTagsSchema,
  type AssetBatchDeleteResponse,
  type AssetBatchUpdateInput,
  type AssetBatchUpdateResponse,
  type AssetCategory,
  type AssetDto,
  type AssetListQuery,
  type AssetListResponse,
  type AssetUpdateInput,
  type AssetKind,
} from '@mfaa/contracts';
import type { Prisma, PrismaClient } from '@mfaa/db';

import { requireWorkspaceMembership } from './access';
import { assertWorkspaceAssetCapacity } from './asset-capacity';
import { writeAudit, type DbClient } from './audit';
import type { CoreConfig, RequestContext } from './config';
import { AppError, errors, isAppError } from './errors';
import {
  ALLOWED_MEDIA_HINT,
  declaredMimeFamily,
  detectMediaType,
  mediaFamilyForKind,
  processImageFile,
  readFileHead,
  sanitizeOriginalName,
} from './media';
import { toAuditContext } from './security';
import type { StorageDisposition, StorageProvider } from './storage.port';

export interface AssetPolicy {
  maxImageBytes: number;
  maxAudioBytes: number;
  maxVideoBytes: number;
  maxAssetsPerWorkspace: number;
  signedUrlTtlSeconds: number;
}

export interface UploadAssetInput {
  tempPath: string;
  originalName: string;
  declaredMimeType?: string | undefined;
  sizeBytes: number;
  category?: AssetCategory | undefined;
  tags?: string[] | undefined;
}

type AssetWithTags = Prisma.AssetGetPayload<{ include: { tags: true } }>;

export function normalizeAssetTags(raw: readonly string[]): string[] {
  const cleaned: string[] = [];
  for (const value of raw) {
    const tag = value.trim();
    if (tag && !cleaned.includes(tag)) {
      cleaned.push(tag);
    }
  }
  const parsed = assetTagsSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      400,
      parsed.error.issues[0]?.message ?? '标签不合法',
      parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    );
  }
  return parsed.data;
}

function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
}

function normalizeKind(value: string): AssetKind {
  const parsed = assetKindSchema.safeParse(value);
  return parsed.success ? parsed.data : 'IMAGE';
}

function normalizeCategory(value: string): AssetCategory {
  const parsed = assetCategorySchema.safeParse(value);
  return parsed.success ? parsed.data : 'GENERAL';
}

/**
 * 素材库领域服务：
 * - 上传：工作空间归属 → 魔数识别 → 声明类型一致性 → 类型大小上限 → 数量/空间预检 → 图片处理 → 存储落盘 → 事务内二次校验并入库
 * - 删除为软删除（deletedAt），随后尽力清理对象存储文件；内容/下载使用短时签名 URL
 */
export class AssetService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: StorageProvider,
    private readonly config: CoreConfig,
    private readonly policy: AssetPolicy,
  ) {}

  private assertStorageReady(): void {
    if (!this.storage.isConfigured()) {
      const missing = this.storage.missingConfig();
      throw new AppError(
        ERROR_CODES.STORAGE_NOT_CONFIGURED,
        503,
        `存储服务尚未配置${missing.length > 0 ? `（缺少：${missing.join('、')}）` : ''}，请联系管理员`,
      );
    }
  }

  private maxBytesFor(kind: AssetKind): number {
    switch (kind) {
      case 'IMAGE':
        return this.policy.maxImageBytes;
      case 'AUDIO':
        return this.policy.maxAudioBytes;
      case 'VIDEO':
        return this.policy.maxVideoBytes;
    }
  }

  private async assertCapacity(db: DbClient, workspaceId: string, incomingBytes: number): Promise<void> {
    await assertWorkspaceAssetCapacity(db, workspaceId, incomingBytes, {
      maxAssetsPerWorkspace: this.policy.maxAssetsPerWorkspace,
    });
  }

  private async safeDelete(key: string): Promise<void> {
    try {
      await this.storage.delete(key);
    } catch {
      // 清理失败不影响主流程结果；后续可由存储清理任务补偿
    }
  }

  private async findAssetForUser(userId: string, assetId: string): Promise<AssetWithTags> {
    const asset = await this.prisma.asset.findFirst({
      where: {
        id: assetId,
        deletedAt: null,
        workspace: { deletedAt: null, memberships: { some: { userId } } },
      },
      include: { tags: { orderBy: { tag: 'asc' } } },
    });
    if (!asset) {
      throw errors.notFound('素材不存在');
    }
    return asset;
  }

  private async toDto(asset: AssetWithTags): Promise<AssetDto> {
    const ttlSeconds = this.policy.signedUrlTtlSeconds;
    const [content, thumbnail, download] = await Promise.all([
      this.storage.createSignedUrl({
        key: asset.storageKey,
        mimeType: asset.mimeType,
        ttlSeconds,
        disposition: 'inline',
      }),
      asset.thumbnailKey
        ? this.storage.createSignedUrl({
            key: asset.thumbnailKey,
            mimeType: 'image/webp',
            ttlSeconds,
            disposition: 'inline',
          })
        : Promise.resolve(null),
      this.storage.createSignedUrl({
        key: asset.storageKey,
        mimeType: asset.mimeType,
        ttlSeconds,
        disposition: 'attachment',
        filename: asset.originalName,
      }),
    ]);

    return {
      id: asset.id,
      workspaceId: asset.workspaceId,
      kind: normalizeKind(asset.kind),
      name: asset.originalName,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      width: asset.width,
      height: asset.height,
      durationMs: asset.durationMs,
      category: normalizeCategory(asset.category),
      source: asset.source === 'GENERATION' ? 'GENERATION' : 'UPLOAD',
      tags: asset.tags.map((item) => item.tag),
      createdAt: asset.createdAt.toISOString(),
      updatedAt: asset.updatedAt.toISOString(),
      urls: { content, thumbnail, download },
    };
  }

  async upload(
    userId: string,
    workspaceId: string,
    input: UploadAssetInput,
    ctx: RequestContext,
  ): Promise<AssetDto> {
    await requireWorkspaceMembership(this.prisma, userId, workspaceId);
    this.assertStorageReady();

    if (input.sizeBytes <= 0) {
      throw new AppError(ERROR_CODES.ASSET_INVALID, 400, '文件内容为空，请重新选择文件');
    }

    const head = await readFileHead(input.tempPath, 64);
    const detected = detectMediaType(head);
    if (!detected) {
      throw new AppError(
        ERROR_CODES.ASSET_TYPE_NOT_ALLOWED,
        415,
        `不支持的文件类型。仅支持：${ALLOWED_MEDIA_HINT}；文件内容与扩展名不一致时会被拒绝`,
      );
    }

    const declaredFamily = declaredMimeFamily(input.declaredMimeType);
    if (declaredFamily && declaredFamily !== mediaFamilyForKind(detected.kind)) {
      throw new AppError(
        ERROR_CODES.ASSET_TYPE_MISMATCH,
        415,
        `文件内容（${detected.label}）与声明的类型不一致，请重新选择文件`,
      );
    }

    const maxBytes = this.maxBytesFor(detected.kind);
    if (input.sizeBytes > maxBytes) {
      throw new AppError(
        ERROR_CODES.ASSET_TOO_LARGE,
        413,
        `${ASSET_KIND_LABELS[detected.kind]}大小不能超过 ${formatMegabytes(maxBytes)}（当前 ${formatMegabytes(input.sizeBytes)}）`,
      );
    }

    // 预检：在图片处理与落盘前快速失败
    await this.assertCapacity(this.prisma, workspaceId, input.sizeBytes);

    let processed: Awaited<ReturnType<typeof processImageFile>> | null = null;
    if (detected.kind === 'IMAGE') {
      try {
        processed = await processImageFile(input.tempPath);
      } catch {
        throw new AppError(ERROR_CODES.ASSET_INVALID, 400, '图片文件损坏或无法解析，请检查后重新上传');
      }
    }

    const tags = normalizeAssetTags(input.tags ?? []);
    const category = input.category ?? 'GENERAL';
    const safeName = sanitizeOriginalName(input.originalName);
    const assetId = randomUUID();
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const baseKey = `workspaces/${workspaceId}/assets/${year}/${month}/${assetId}`;
    const storageKey = `${baseKey}/original.${detected.ext}`;
    const thumbnailKey = processed ? `${baseKey}/thumbnail.webp` : null;

    let originalWritten = false;
    let thumbnailWritten = false;
    try {
      await this.storage.putFile(storageKey, input.tempPath, detected.mimeType);
      originalWritten = true;
      if (thumbnailKey && processed) {
        await this.storage.putBuffer(thumbnailKey, processed.thumbnail, 'image/webp');
        thumbnailWritten = true;
      }
    } catch (error) {
      if (originalWritten) {
        await this.safeDelete(storageKey);
      }
      if (thumbnailWritten && thumbnailKey) {
        await this.safeDelete(thumbnailKey);
      }
      if (isAppError(error)) {
        throw error;
      }
      throw new AppError(ERROR_CODES.UPLOAD_FAILED, 500, '文件保存失败，请稍后重试');
    }

    const audit = toAuditContext(ctx, this.config.privacyPepper);
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        // 事务内二次校验，降低并发上传突破配额/数量上限的风险
        await this.assertCapacity(tx, workspaceId, input.sizeBytes);
        const asset = await tx.asset.create({
          data: {
            id: assetId,
            workspaceId,
            uploaderId: userId,
            kind: detected.kind,
            originalName: safeName,
            mimeType: detected.mimeType,
            sizeBytes: input.sizeBytes,
            storageKey,
            thumbnailKey,
            width: processed?.width ?? null,
            height: processed?.height ?? null,
            category,
            source: 'UPLOAD',
            tags: tags.length > 0 ? { create: tags.map((tag) => ({ tag })) } : undefined,
          },
          include: { tags: { orderBy: { tag: 'asc' } } },
        });
        await writeAudit(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'asset.upload',
          resourceType: 'asset',
          resourceId: asset.id,
          requestId: audit.requestId,
          ipHash: audit.ipHash,
          meta: { kind: detected.kind, mimeType: detected.mimeType, sizeBytes: input.sizeBytes, category },
        });
        return asset;
      });
      return await this.toDto(created);
    } catch (error) {
      await this.safeDelete(storageKey);
      if (thumbnailKey) {
        await this.safeDelete(thumbnailKey);
      }
      throw error;
    }
  }

  async list(userId: string, workspaceId: string, query: AssetListQuery): Promise<AssetListResponse> {
    await requireWorkspaceMembership(this.prisma, userId, workspaceId);
    this.assertStorageReady();

    if (query.cursor) {
      const cursorAsset = await this.prisma.asset.findFirst({
        where: { id: query.cursor, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!cursorAsset) {
        throw errors.validation('分页游标无效');
      }
    }

    const where: Prisma.AssetWhereInput = { workspaceId, deletedAt: null };
    if (query.kind) {
      where.kind = query.kind;
    }
    if (query.category) {
      where.category = query.category;
    }
    if (query.source) {
      where.source = query.source;
    }
    const keyword = query.q?.trim();
    if (keyword) {
      where.originalName = { contains: keyword };
    }
    if (query.tag) {
      where.tags = { some: { tag: query.tag } };
    }

    let orderBy: Prisma.AssetOrderByWithRelationInput[];
    switch (query.sort) {
      case 'oldest':
        orderBy = [{ createdAt: 'asc' }, { id: 'asc' }];
        break;
      case 'name':
        orderBy = [{ originalName: 'asc' }, { id: 'desc' }];
        break;
      case 'size':
        orderBy = [{ sizeBytes: 'desc' }, { id: 'desc' }];
        break;
      case 'newest':
      default:
        orderBy = [{ createdAt: 'desc' }, { id: 'desc' }];
        break;
    }

    const [rows, tagRows] = await Promise.all([
      this.prisma.asset.findMany({
        where,
        include: { tags: { orderBy: { tag: 'asc' } } },
        orderBy,
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      }),
      this.prisma.assetTag.findMany({
        where: { asset: { workspaceId, deletedAt: null } },
        select: { tag: true },
        distinct: ['tag'],
        orderBy: { tag: 'asc' },
      }),
    ]);

    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    const last = page[page.length - 1];
    const items = await Promise.all(page.map((asset) => this.toDto(asset)));

    return {
      items,
      nextCursor: hasMore && last ? last.id : null,
      availableTags: tagRows.map((row) => row.tag),
    };
  }

  async get(userId: string, assetId: string): Promise<AssetDto> {
    this.assertStorageReady();
    const asset = await this.findAssetForUser(userId, assetId);
    return this.toDto(asset);
  }

  async update(userId: string, assetId: string, input: AssetUpdateInput, ctx: RequestContext): Promise<AssetDto> {
    this.assertStorageReady();
    const asset = await this.findAssetForUser(userId, assetId);
    const tags = input.tags !== undefined ? normalizeAssetTags(input.tags) : undefined;
    const audit = toAuditContext(ctx, this.config.privacyPepper);

    const updated = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.AssetUpdateInput = {};
      if (input.name !== undefined) {
        data.originalName = input.name;
      }
      if (input.category !== undefined) {
        data.category = input.category;
      }
      if (tags !== undefined) {
        data.tags = { deleteMany: {}, create: tags.map((tag) => ({ tag })) };
      }
      const next = await tx.asset.update({
        where: { id: asset.id },
        data,
        include: { tags: { orderBy: { tag: 'asc' } } },
      });
      await writeAudit(tx, {
        workspaceId: asset.workspaceId,
        actorUserId: userId,
        action: 'asset.update',
        resourceType: 'asset',
        resourceId: asset.id,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { fields: Object.keys(input).filter((key) => input[key as keyof AssetUpdateInput] !== undefined) },
      });
      return next;
    });

    return this.toDto(updated);
  }

  async delete(userId: string, assetId: string, ctx: RequestContext): Promise<{ deleted: true; id: string }> {
    const asset = await this.findAssetForUser(userId, assetId);
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.asset.update({ where: { id: asset.id }, data: { deletedAt: now } });
      await tx.assetTag.deleteMany({ where: { assetId: asset.id } });
      await writeAudit(tx, {
        workspaceId: asset.workspaceId,
        actorUserId: userId,
        action: 'asset.delete',
        resourceType: 'asset',
        resourceId: asset.id,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { kind: asset.kind, sizeBytes: asset.sizeBytes },
      });
    });

    await Promise.allSettled([
      this.safeDelete(asset.storageKey),
      ...(asset.thumbnailKey ? [this.safeDelete(asset.thumbnailKey)] : []),
    ]);

    return { deleted: true, id: asset.id };
  }

  /** 批量删除：入参为素材 ID（可跨当前用户有权限的工作空间）；任一素材不可访问则整批 404，不产生部分删除。 */
  async batchDeleteAcrossWorkspaces(
    userId: string,
    ids: string[],
    ctx: RequestContext,
  ): Promise<AssetBatchDeleteResponse> {
    const uniqueIds = [...new Set(ids)];
    const assets = await this.prisma.asset.findMany({
      where: {
        id: { in: uniqueIds },
        deletedAt: null,
        workspace: { deletedAt: null, memberships: { some: { userId } } },
      },
      select: { id: true, workspaceId: true, storageKey: true, thumbnailKey: true },
    });
    if (assets.length !== uniqueIds.length) {
      throw errors.notFound('部分素材不存在或已被删除，请刷新后重试');
    }

    const groups = new Map<string, typeof assets>();
    for (const asset of assets) {
      const group = groups.get(asset.workspaceId) ?? [];
      group.push(asset);
      groups.set(asset.workspaceId, group);
    }

    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      for (const [workspaceId, group] of groups) {
        const groupIds = group.map((asset) => asset.id);
        await tx.asset.updateMany({
          where: { id: { in: groupIds }, workspaceId, deletedAt: null },
          data: { deletedAt: now },
        });
        await tx.assetTag.deleteMany({ where: { assetId: { in: groupIds } } });
        await writeAudit(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'asset.batch_delete',
          resourceType: 'asset',
          requestId: audit.requestId,
          ipHash: audit.ipHash,
          meta: { count: groupIds.length },
        });
      }
    });

    await Promise.allSettled(
      assets.flatMap((asset) => [
        this.safeDelete(asset.storageKey),
        ...(asset.thumbnailKey ? [this.safeDelete(asset.thumbnailKey)] : []),
      ]),
    );

    return { deletedIds: uniqueIds };
  }

  /** 批量编辑：入参为素材 ID；任一素材不可访问则整批 404；标签超过上限时整批不修改。 */
  async batchUpdateAcrossWorkspaces(
    userId: string,
    input: AssetBatchUpdateInput,
    ctx: RequestContext,
  ): Promise<AssetBatchUpdateResponse> {
    const uniqueIds = [...new Set(input.ids)];
    const assets = await this.prisma.asset.findMany({
      where: {
        id: { in: uniqueIds },
        deletedAt: null,
        workspace: { deletedAt: null, memberships: { some: { userId } } },
      },
      include: { tags: true },
    });
    if (assets.length !== uniqueIds.length) {
      throw errors.notFound('部分素材不存在或已被删除，请刷新后重试');
    }

    const addTags = normalizeAssetTags(input.addTags ?? []);
    const removeTags = normalizeAssetTags(input.removeTags ?? []);
    const removeSet = new Set(removeTags);
    const tagsTouched = input.addTags !== undefined || input.removeTags !== undefined;

    const nextTags = new Map<string, string[]>();
    for (const asset of assets) {
      let tags = asset.tags.map((item) => item.tag);
      if (removeTags.length > 0) {
        tags = tags.filter((tag) => !removeSet.has(tag));
      }
      if (addTags.length > 0) {
        for (const tag of addTags) {
          if (!tags.includes(tag)) {
            tags.push(tag);
          }
        }
      }
      if (tags.length > MAX_TAGS_PER_ASSET) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          400,
          `批量修改后“${asset.originalName}”的标签将超过 ${MAX_TAGS_PER_ASSET} 个，请减少添加的标签`,
        );
      }
      nextTags.set(asset.id, tags);
    }

    const groups = new Map<string, typeof assets>();
    for (const asset of assets) {
      const group = groups.get(asset.workspaceId) ?? [];
      group.push(asset);
      groups.set(asset.workspaceId, group);
    }

    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const fields = [
      ...(input.category !== undefined ? ['category'] : []),
      ...(input.addTags !== undefined ? ['addTags'] : []),
      ...(input.removeTags !== undefined ? ['removeTags'] : []),
    ];
    await this.prisma.$transaction(async (tx) => {
      for (const asset of assets) {
        const data: Prisma.AssetUpdateInput = {};
        if (input.category !== undefined) {
          data.category = input.category;
        }
        if (tagsTouched) {
          data.tags = { deleteMany: {}, create: (nextTags.get(asset.id) ?? []).map((tag) => ({ tag })) };
        }
        await tx.asset.update({ where: { id: asset.id }, data });
      }
      for (const [workspaceId, group] of groups) {
        await writeAudit(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'asset.batch_update',
          resourceType: 'asset',
          requestId: audit.requestId,
          ipHash: audit.ipHash,
          meta: { count: group.length, fields },
        });
      }
    });

    return { updatedIds: uniqueIds };
  }

  async createRedirectUrl(userId: string, assetId: string, disposition: StorageDisposition): Promise<string> {
    this.assertStorageReady();
    const asset = await this.findAssetForUser(userId, assetId);
    return this.storage.createSignedUrl({
      key: asset.storageKey,
      mimeType: asset.mimeType,
      ttlSeconds: this.policy.signedUrlTtlSeconds,
      disposition,
      filename: asset.originalName,
    });
  }

  /** 解析本地签名文件 token；无效/过期统一返回 403 SIGNED_URL_INVALID。 */
  async resolveSignedToken(token: string) {
    const resolver = this.storage.resolveSignedToken;
    if (!resolver) {
      throw new AppError(ERROR_CODES.SIGNED_URL_INVALID, 403, '链接无效或已过期，请刷新页面后重试');
    }
    const file = await resolver.call(this.storage, token);
    if (!file) {
      throw new AppError(ERROR_CODES.SIGNED_URL_INVALID, 403, '链接无效或已过期，请刷新页面后重试');
    }
    return file;
  }
}
