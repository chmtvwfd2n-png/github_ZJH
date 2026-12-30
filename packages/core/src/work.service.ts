import {
  ERROR_CODES,
  assetKindSchema,
  getToolDefinition,
  type AssetKind,
  type WorkCoverDto,
  type WorkDeleteResponse,
  type WorkDetailDto,
  type WorkDto,
  type WorkItemDto,
  type WorkListQuery,
  type WorkListResponse,
  type WorkUpdateInput,
  type WorkUrlsDto,
} from '@mfaa/contracts';
import type { Asset, Prisma, PrismaClient, Work } from '@mfaa/db';

import { requireWorkspaceMembership } from './access';
import { writeAudit } from './audit';
import type { CoreConfig, RequestContext } from './config';
import { AppError, errors } from './errors';
import { toAuditContext } from './security';
import type { StorageProvider } from './storage.port';

const DEFAULT_WORK_TOOL_NAMES: Record<string, string> = {
  'mock.echo': '内部回显测试（模拟）',
};

function workToolName(toolKey: string): string {
  return getToolDefinition(toolKey)?.name ?? DEFAULT_WORK_TOOL_NAMES[toolKey] ?? toolKey;
}

function normalizeKind(value: string): AssetKind {
  const parsed = assetKindSchema.safeParse(value);
  return parsed.success ? parsed.data : 'IMAGE';
}

type WorkWithItems = Prisma.WorkGetPayload<{
  include: { items: { include: { asset: true } } };
}>;

interface WorkSource {
  toolKey: string;
  isDemo: boolean;
}

export interface WorkServiceOptions {
  signedUrlTtlSeconds?: number;
}

/**
 * 作品库领域服务：
 * - 作品由“保存结果到作品”写入（Work / WorkItem / 素材），本服务只负责查询、筛选、重命名、收藏与软删除
 * - 删除作品只软删除 Work（不删除素材，也不删除来源任务的结果）；素材被用户删除后不再出现在作品条目与封面中
 * - 所有访问均校验工作空间成员关系；非成员与不存在统一返回 404
 */
export class WorkService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: CoreConfig,
    private readonly storage: StorageProvider,
    private readonly options: WorkServiceOptions = {},
  ) {}

  private get ttlSeconds(): number {
    return this.options.signedUrlTtlSeconds ?? 900;
  }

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

  private async signAsset(asset: Asset): Promise<WorkUrlsDto> {
    const [content, thumbnail, download] = await Promise.all([
      this.storage.createSignedUrl({
        key: asset.storageKey,
        mimeType: asset.mimeType,
        ttlSeconds: this.ttlSeconds,
        disposition: 'inline',
      }),
      asset.thumbnailKey
        ? this.storage.createSignedUrl({
            key: asset.thumbnailKey,
            mimeType: 'image/webp',
            ttlSeconds: this.ttlSeconds,
            disposition: 'inline',
          })
        : Promise.resolve(null),
      this.storage.createSignedUrl({
        key: asset.storageKey,
        mimeType: asset.mimeType,
        ttlSeconds: this.ttlSeconds,
        disposition: 'attachment',
        filename: asset.originalName,
      }),
    ]);
    return { content, thumbnail, download };
  }

  private async loadSources(workspaceId: string, works: readonly Work[]): Promise<Map<string, WorkSource>> {
    const ids = [...new Set(works.map((work) => work.sourceJobId).filter((id): id is string => Boolean(id)))];
    if (ids.length === 0) {
      return new Map();
    }
    const jobs = await this.prisma.generationJob.findMany({
      where: { id: { in: ids }, workspaceId },
      select: { id: true, toolKey: true, isDemo: true },
    });
    return new Map(jobs.map((job) => [job.id, { toolKey: job.toolKey, isDemo: job.isDemo }]));
  }

  private async toWorkspaceDtos(workspaceId: string, works: readonly Work[]): Promise<WorkDto[]> {
    if (works.length === 0) {
      return [];
    }
    const workIds = works.map((work) => work.id);
    const [itemRows, sources] = await Promise.all([
      this.prisma.workItem.findMany({
        where: { workId: { in: workIds }, asset: { deletedAt: null } },
        include: { asset: true },
        orderBy: [{ sortIndex: 'asc' }, { id: 'asc' }],
      }),
      this.loadSources(workspaceId, works),
    ]);
    const itemsByWork = new Map<string, Asset[]>();
    for (const row of itemRows) {
      const list = itemsByWork.get(row.workId) ?? [];
      list.push(row.asset);
      itemsByWork.set(row.workId, list);
    }
    return Promise.all(
      works.map(async (work) => {
        const assets = itemsByWork.get(work.id) ?? [];
        const coverAsset = assets.find((asset) => asset.id === work.coverAssetId) ?? assets[0] ?? null;
        let cover: WorkCoverDto | null = null;
        if (coverAsset) {
          const urls = await this.signAsset(coverAsset);
          cover = { assetId: coverAsset.id, url: urls.content, thumbnailUrl: urls.thumbnail ?? urls.content };
        }
        const source = work.sourceJobId ? sources.get(work.sourceJobId) : undefined;
        return {
          id: work.id,
          workspaceId: work.workspaceId,
          title: work.title,
          kind: normalizeKind(work.kind),
          cover,
          sourceJobId: work.sourceJobId,
          sourceToolKey: source?.toolKey ?? null,
          sourceToolName: source ? workToolName(source.toolKey) : null,
          isDemo: source?.isDemo ?? false,
          isFavorite: work.isFavorite,
          itemCount: assets.length,
          createdAt: work.createdAt.toISOString(),
          updatedAt: work.updatedAt.toISOString(),
        };
      }),
    );
  }

  private async findWorkForUser(userId: string, workId: string): Promise<WorkWithItems> {
    const work = await this.prisma.work.findFirst({
      where: {
        id: workId,
        deletedAt: null,
        workspace: { deletedAt: null, memberships: { some: { userId } } },
      },
      include: { items: { orderBy: [{ sortIndex: 'asc' }, { id: 'asc' }], include: { asset: true } } },
    });
    if (!work) {
      throw errors.notFound('作品不存在');
    }
    return work;
  }

  async list(userId: string, workspaceId: string, query: WorkListQuery): Promise<WorkListResponse> {
    await requireWorkspaceMembership(this.prisma, userId, workspaceId);
    this.assertStorageReady();

    if (query.cursor) {
      const cursorWork = await this.prisma.work.findFirst({
        where: { id: query.cursor, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!cursorWork) {
        throw errors.validation('分页游标无效');
      }
    }

    const where: Prisma.WorkWhereInput = { workspaceId, deletedAt: null };
    if (query.kind) {
      where.kind = query.kind;
    }
    if (query.favorite !== undefined) {
      where.isFavorite = query.favorite;
    }
    const keyword = query.q?.trim();
    if (keyword) {
      where.title = { contains: keyword };
    }
    if (query.toolKey) {
      const jobs = await this.prisma.generationJob.findMany({
        where: { workspaceId, toolKey: query.toolKey },
        select: { id: true },
      });
      if (jobs.length === 0) {
        return { items: [], nextCursor: null };
      }
      where.sourceJobId = { in: jobs.map((job) => job.id) };
    }

    const rows = await this.prisma.work.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    const last = page[page.length - 1];
    return {
      items: await this.toWorkspaceDtos(workspaceId, page),
      nextCursor: hasMore && last ? last.id : null,
    };
  }

  async get(userId: string, workId: string): Promise<WorkDetailDto> {
    this.assertStorageReady();
    const work = await this.findWorkForUser(userId, workId);
    const [sources] = await Promise.all([this.loadSources(work.workspaceId, [work])]);
    const source = work.sourceJobId ? sources.get(work.sourceJobId) : undefined;

    const visibleAssets = work.items.map((item) => item.asset).filter((asset) => asset.deletedAt === null);
    const items: WorkItemDto[] = await Promise.all(
      work.items
        .filter((item) => item.asset.deletedAt === null)
        .map(async (item) => ({
          id: item.id,
          assetId: item.assetId,
          role: item.role,
          sortIndex: item.sortIndex,
          kind: normalizeKind(item.asset.kind),
          name: item.asset.originalName,
          mimeType: item.asset.mimeType,
          width: item.asset.width,
          height: item.asset.height,
          urls: await this.signAsset(item.asset),
          createdAt: item.asset.createdAt.toISOString(),
        })),
    );
    const coverAsset = visibleAssets.find((asset) => asset.id === work.coverAssetId) ?? visibleAssets[0] ?? null;
    let cover: WorkCoverDto | null = null;
    if (coverAsset) {
      const urls = await this.signAsset(coverAsset);
      cover = { assetId: coverAsset.id, url: urls.content, thumbnailUrl: urls.thumbnail ?? urls.content };
    }

    return {
      id: work.id,
      workspaceId: work.workspaceId,
      title: work.title,
      kind: normalizeKind(work.kind),
      cover,
      sourceJobId: work.sourceJobId,
      sourceToolKey: source?.toolKey ?? null,
      sourceToolName: source ? workToolName(source.toolKey) : null,
      isDemo: source?.isDemo ?? false,
      isFavorite: work.isFavorite,
      itemCount: items.length,
      items,
      createdAt: work.createdAt.toISOString(),
      updatedAt: work.updatedAt.toISOString(),
    };
  }

  async update(userId: string, workId: string, input: WorkUpdateInput, ctx: RequestContext): Promise<WorkDetailDto> {
    const work = await this.findWorkForUser(userId, workId);
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    await this.prisma.$transaction(async (tx) => {
      const data: Prisma.WorkUpdateInput = {};
      if (input.title !== undefined) {
        data.title = input.title;
      }
      if (input.isFavorite !== undefined) {
        data.isFavorite = input.isFavorite;
      }
      await tx.work.update({ where: { id: work.id }, data });
      await writeAudit(tx, {
        workspaceId: work.workspaceId,
        actorUserId: userId,
        action: 'work.update',
        resourceType: 'work',
        resourceId: work.id,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: {
          fields: Object.keys(input).filter((key) => input[key as keyof WorkUpdateInput] !== undefined),
          isFavorite: input.isFavorite ?? work.isFavorite,
        },
      });
    });
    return this.get(userId, work.id);
  }

  /** 软删除作品：仅标记 Work.deletedAt，不删除素材、不删除来源任务及其结果文件。 */
  async remove(userId: string, workId: string, ctx: RequestContext): Promise<WorkDeleteResponse> {
    const work = await this.findWorkForUser(userId, workId);
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    await this.prisma.$transaction(async (tx) => {
      await tx.work.update({ where: { id: work.id }, data: { deletedAt: new Date() } });
      await writeAudit(tx, {
        workspaceId: work.workspaceId,
        actorUserId: userId,
        action: 'work.delete',
        resourceType: 'work',
        resourceId: work.id,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { kind: work.kind, itemCount: work.items.length },
      });
    });
    return { deleted: true, id: work.id };
  }
}
