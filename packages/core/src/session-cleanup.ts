import type { PrismaClient } from '@mfaa/db';

/**
 * 会话历史清理：删除已撤销 / 已过期的会话记录，并把每个用户仍然有效的会话限制在最近 keepActivePerUser 条
 * （与 AuthService.listSessions 只返回最近 50 条一致——更早的有效会话既不在设置页展示也无法通过接口下线，属于不可见的历史会话）。
 * 由维护脚本 apps/api/scripts/cleanup-sessions.ts（pnpm sessions:cleanup）调用；只操作 Session 表，不影响其他数据。
 */
export const SESSION_CLEANUP_DEFAULT_KEEP_ACTIVE = 50;

export interface SessionCleanupOptions {
  /** 判定过期的当前时间（默认 new Date()） */
  now?: Date;
  /** 每个用户保留的最近有效会话数（默认 50，与 /auth/sessions 展示上限一致；最小 1） */
  keepActivePerUser?: number;
  /** 仅统计不删除 */
  dryRun?: boolean;
}

export interface SessionCleanupOverflowUser {
  userId: string;
  active: number;
  removed: number;
}

export interface SessionCleanupResult {
  now: string;
  keepActivePerUser: number;
  dryRun: boolean;
  /** 已撤销的会话数（revokedAt 非空，含同时已过期的） */
  revoked: number;
  /** 未撤销但已过期的会话数（expiresAt <= now） */
  expired: number;
  /** 仍然有效但超出每用户保留上限的旧会话数 */
  overflow: number;
  total: number;
  /** 实际删除数（dryRun 时为 0） */
  deleted: number;
  overflowUsers: SessionCleanupOverflowUser[];
}

export async function cleanupSessions(prisma: PrismaClient, options: SessionCleanupOptions = {}): Promise<SessionCleanupResult> {
  const now = options.now ?? new Date();
  const keepActivePerUser = Math.max(1, Math.floor(options.keepActivePerUser ?? SESSION_CLEANUP_DEFAULT_KEEP_ACTIVE));
  const dryRun = options.dryRun === true;

  const revokedWhere = { revokedAt: { not: null } };
  const expiredWhere = { revokedAt: null, expiresAt: { lte: now } };
  const activeWhere = { revokedAt: null, expiresAt: { gt: now } };

  const [revoked, expired, activeGroups] = await Promise.all([
    prisma.session.count({ where: revokedWhere }),
    prisma.session.count({ where: expiredWhere }),
    prisma.session.groupBy({
      by: ['userId'],
      where: activeWhere,
      _count: { id: true },
    }),
  ]);

  const overflowUsers: SessionCleanupOverflowUser[] = [];
  const overflowIds: string[] = [];
  for (const group of activeGroups) {
    const active = group._count.id;
    if (active <= keepActivePerUser) {
      continue;
    }
    const stale = await prisma.session.findMany({
      where: { ...activeWhere, userId: group.userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: keepActivePerUser,
      select: { id: true },
    });
    overflowUsers.push({ userId: group.userId, active, removed: stale.length });
    overflowIds.push(...stale.map((item) => item.id));
  }

  const overflow = overflowIds.length;
  const total = revoked + expired + overflow;

  let deleted = 0;
  if (!dryRun && total > 0) {
    deleted = await prisma.$transaction(async (tx) => {
      let count = 0;
      if (revoked > 0) {
        count += (await tx.session.deleteMany({ where: revokedWhere })).count;
      }
      if (expired > 0) {
        count += (await tx.session.deleteMany({ where: expiredWhere })).count;
      }
      if (overflowIds.length > 0) {
        count += (await tx.session.deleteMany({ where: { id: { in: overflowIds } } })).count;
      }
      return count;
    });
  }

  return {
    now: now.toISOString(),
    keepActivePerUser,
    dryRun,
    revoked,
    expired,
    overflow,
    total,
    deleted,
    overflowUsers,
  };
}
