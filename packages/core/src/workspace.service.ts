import { ERROR_CODES } from '@mfaa/contracts';
import type {
  LedgerListResponse,
  LedgerQuery,
  MemberListResponse,
  PlansResponse,
  SubscriptionResponse,
  WorkspaceCreateInput,
  WorkspaceDetailDto,
  WorkspaceSummaryDto,
  WorkspaceUpdateInput,
  WorkspaceUsageDto,
} from '@mfaa/contracts';
import type { PrismaClient } from '@mfaa/db';

import { writeAudit } from './audit';
import type { CoreConfig, RequestContext } from './config';
import { AppError, errors } from './errors';
import { toPlanDto, toWorkspaceDetail, toWorkspaceSummary, type MembershipRole, type MembershipWithWorkspace } from './mappers';
import { provisionWorkspace } from './provisioning';
import { findUserMemberships } from './queries';
import { toAuditContext } from './security';

const MAX_OWNED_WORKSPACES = 5;

const MEMBERSHIP_INCLUDE = {
  workspace: {
    include: {
      subscription: { include: { plan: true } },
      creditAccount: true,
    },
  },
} as const;

export class WorkspaceService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: CoreConfig,
  ) {}

  /** 校验成员关系；非成员与不存在统一返回 404，避免泄露工作空间是否存在。 */
  private async requireMembership(userId: string, workspaceId: string): Promise<MembershipWithWorkspace> {
    const membership = await this.prisma.membership.findFirst({
      where: { workspaceId, userId, workspace: { deletedAt: null } },
      include: MEMBERSHIP_INCLUDE,
    });
    if (
      !membership ||
      membership.workspace.subscription === null ||
      membership.workspace.creditAccount === null
    ) {
      throw errors.notFound('工作空间不存在');
    }
    return membership as MembershipWithWorkspace;
  }

  async listForUser(userId: string): Promise<WorkspaceSummaryDto[]> {
    const memberships = await findUserMemberships(this.prisma, userId);
    return memberships.map(toWorkspaceSummary);
  }

  async create(userId: string, input: WorkspaceCreateInput, ctx: RequestContext): Promise<WorkspaceDetailDto> {
    const ownedCount = await this.prisma.membership.count({
      where: { userId, workspace: { ownerId: userId, deletedAt: null } },
    });
    if (ownedCount >= MAX_OWNED_WORKSPACES) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 400, `最多可创建 ${MAX_OWNED_WORKSPACES} 个工作空间`);
    }

    const audit = toAuditContext(ctx, this.config.privacyPepper);
    const { workspaceId } = await this.prisma.$transaction((tx) =>
      provisionWorkspace(tx, { ownerId: userId, name: input.name, source: 'create', audit }),
    );
    return this.get(userId, workspaceId);
  }

  async get(userId: string, workspaceId: string): Promise<WorkspaceDetailDto> {
    const membership = await this.requireMembership(userId, workspaceId);
    return toWorkspaceDetail(membership);
  }

  async update(
    userId: string,
    workspaceId: string,
    input: WorkspaceUpdateInput,
    ctx: RequestContext,
  ): Promise<WorkspaceDetailDto> {
    const membership = await this.requireMembership(userId, workspaceId);
    const role: MembershipRole = membership.role === 'OWNER' || membership.role === 'ADMIN' ? membership.role : 'MEMBER';
    if (role === 'MEMBER') {
      throw errors.forbidden('只有工作空间所有者或管理员可以修改名称');
    }
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    await this.prisma.$transaction(async (tx) => {
      await tx.workspace.update({ where: { id: workspaceId }, data: { name: input.name } });
      await writeAudit(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workspace.update',
        resourceType: 'workspace',
        resourceId: workspaceId,
        requestId: audit.requestId,
        ipHash: audit.ipHash,
        meta: { fields: ['name'] },
      });
    });
    return this.get(userId, workspaceId);
  }

  async getUsage(userId: string, workspaceId: string): Promise<WorkspaceUsageDto> {
    const membership = await this.requireMembership(userId, workspaceId);
    const [assetAggregate, workCount, jobCount] = await Promise.all([
      this.prisma.asset.aggregate({
        where: { workspaceId, deletedAt: null },
        _sum: { sizeBytes: true },
        _count: true,
      }),
      this.prisma.work.count({ where: { workspaceId, deletedAt: null } }),
      this.prisma.generationJob.count({ where: { workspaceId } }),
    ]);

    const storageQuotaMb = membership.workspace.storageQuotaMb;
    return {
      creditsAvailable: membership.workspace.creditAccount?.available ?? 0,
      storageUsedBytes: assetAggregate._sum.sizeBytes ?? 0,
      storageQuotaBytes: storageQuotaMb * 1024 * 1024,
      storageQuotaMb,
      assetCount: assetAggregate._count,
      workCount,
      jobCount,
    };
  }

  async getLedger(userId: string, workspaceId: string, query: LedgerQuery): Promise<LedgerListResponse> {
    await this.requireMembership(userId, workspaceId);

    if (query.cursor) {
      const cursorEntry = await this.prisma.creditLedger.findFirst({
        where: { id: query.cursor, workspaceId },
        select: { id: true },
      });
      if (!cursorEntry) {
        throw errors.validation('分页游标无效');
      }
    }

    const rows = await this.prisma.creditLedger.findMany({
      where: {
        workspaceId,
        ...(query.type ? { type: query.type } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });

    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    const last = page[page.length - 1];

    return {
      items: page.map((entry) => ({
        id: entry.id,
        type: entry.type === 'GRANT' || entry.type === 'CONSUME' || entry.type === 'REFUND' || entry.type === 'ADJUST' ? entry.type : 'ADJUST',
        amount: entry.amount,
        balanceAfter: entry.balanceAfter,
        jobId: entry.jobId,
        note: entry.note,
        createdAt: entry.createdAt.toISOString(),
      })),
      nextCursor: hasMore && last ? last.id : null,
    };
  }

  async listMembers(userId: string, workspaceId: string): Promise<MemberListResponse> {
    await this.requireMembership(userId, workspaceId);
    const members = await this.prisma.membership.findMany({
      where: { workspaceId },
      include: { user: { select: { id: true, email: true, nickname: true, avatarKey: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return {
      items: members.map((member) => ({
        userId: member.user.id,
        email: member.user.email,
        nickname: member.user.nickname,
        avatarKey: member.user.avatarKey,
        role: member.role === 'OWNER' || member.role === 'ADMIN' ? member.role : 'MEMBER',
        joinedAt: member.createdAt.toISOString(),
      })),
    };
  }

  async getSubscription(userId: string, workspaceId: string): Promise<SubscriptionResponse> {
    const membership = await this.requireMembership(userId, workspaceId);
    const subscription = membership.workspace.subscription;
    const plan = membership.workspace.subscription?.plan;
    if (!subscription || !plan) {
      throw errors.notFound('订阅信息不存在');
    }
    return {
      subscription: {
        id: subscription.id,
        status: subscription.status,
        periodStart: subscription.periodStart.toISOString(),
        periodEnd: subscription.periodEnd.toISOString(),
        plan: toPlanDto(plan),
      },
      paymentEnabled: false,
    };
  }

  async listPlans(): Promise<PlansResponse> {
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
    return { items: plans.map(toPlanDto), paymentEnabled: false };
  }

  /** 支付占位：没有支付资质与正式配置时绝不扣款、不伪造成功。 */
  async checkout(userId: string, workspaceId: string, ctx: RequestContext): Promise<never> {
    await this.requireMembership(userId, workspaceId);
    const audit = toAuditContext(ctx, this.config.privacyPepper);
    await writeAudit(this.prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'subscription.checkout_blocked',
      resourceType: 'subscription',
      resourceId: workspaceId,
      requestId: audit.requestId,
      ipHash: audit.ipHash,
      meta: { reason: 'PAYMENT_NOT_CONFIGURED' },
    });
    throw new AppError(
      ERROR_CODES.PAYMENT_NOT_CONFIGURED,
      501,
      '支付功能尚未开放，当前不会产生任何扣款；请在具备支付资质与正式配置后再使用',
    );
  }
}
