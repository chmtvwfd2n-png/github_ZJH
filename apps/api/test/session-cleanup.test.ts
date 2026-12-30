import { cleanupSessions, SESSION_CLEANUP_DEFAULT_KEEP_ACTIVE } from '@mfaa/core';
import { PrismaClient } from '@mfaa/db';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

const prisma = new PrismaClient();
const createdUserIds: string[] = [];

interface SessionFixture {
  createdAt: Date;
  expiresAt: Date;
  revokedAt?: Date | null;
}

async function createUserWithSessions(sessions: SessionFixture[]): Promise<{ userId: string; sessionIds: string[] }> {
  const userId = crypto.randomUUID();
  await prisma.user.create({
    data: { id: userId, email: `session-cleanup-${userId}@example.com`, nickname: '清理测试', passwordHash: 'not-used' },
  });
  createdUserIds.push(userId);
  const sessionIds: string[] = [];
  for (const [index, item] of sessions.entries()) {
    const session = await prisma.session.create({
      data: {
        userId,
        tokenHash: `session-cleanup-${userId}-${index}`,
        createdAt: item.createdAt,
        expiresAt: item.expiresAt,
        revokedAt: item.revokedAt ?? null,
        userAgent: 'vitest-session-cleanup',
      },
    });
    sessionIds.push(session.id);
  }
  return { userId, sessionIds };
}

describe('会话历史清理 cleanupSessions', () => {
  beforeAll(async () => {
    await prisma.$connect();
    // 清掉此前测试文件可能遗留的已撤销/已过期会话（保留全部有效会话），保证本文件内的计数可精确断言
    await cleanupSessions(prisma, { keepActivePerUser: 1_000_000 });
  });

  afterEach(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds.splice(0) } } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('dry-run 只统计不删除：区分已撤销（含同时过期）、已过期（未撤销）与超出每用户保留上限的旧有效会话', async () => {
    const now = new Date('2026-12-30T12:00:00.000Z');
    const base = now.getTime();
    // 4 条有效会话（index 0 最新），keep=2 → 应清理后 2 条
    const active: SessionFixture[] = [1, 2, 3, 4].map((n) => ({
      createdAt: new Date(base - n * 60_000),
      expiresAt: new Date(base + 24 * 3600_000),
    }));
    const { userId, sessionIds } = await createUserWithSessions([
      ...active,
      { createdAt: new Date(base - 10 * 60_000), expiresAt: new Date(base + 3600_000), revokedAt: new Date(base - 3600_000) }, // 已撤销（未过期）
      { createdAt: new Date(base - 11 * 60_000), expiresAt: new Date(base - 60_000), revokedAt: new Date(base - 3600_000) }, // 已撤销且已过期 → 只计已撤销
      { createdAt: new Date(base - 12 * 60_000), expiresAt: new Date(base) }, // expiresAt === now → 计已过期
    ]);
    const other = await createUserWithSessions([
      { createdAt: new Date(base - 60_000), expiresAt: new Date(base + 3600_000) },
      { createdAt: new Date(base - 120_000), expiresAt: new Date(base + 3600_000) },
    ]);

    const result = await cleanupSessions(prisma, { now, keepActivePerUser: 2, dryRun: true });
    expect(result).toMatchObject({
      dryRun: true,
      keepActivePerUser: 2,
      revoked: 2,
      expired: 1,
      overflow: 2,
      total: 5,
      deleted: 0,
    });
    expect(result.overflowUsers).toEqual([{ userId, active: 4, removed: 2 }]);
    expect(result.overflowUsers.some((item) => item.userId === other.userId)).toBe(false);

    // 未删除任何记录
    expect(await prisma.session.count({ where: { userId } })).toBe(7);
    expect(await prisma.session.count({ where: { userId: other.userId } })).toBe(2);
    expect(await prisma.session.findMany({ where: { userId }, select: { id: true } })).toHaveLength(sessionIds.length);
  });

  it('实际删除：清理已撤销/已过期/超出上限的旧有效会话，保留最近 keep 条有效会话与其他用户的会话，再次运行幂等', async () => {
    const now = new Date();
    const base = now.getTime();
    const active: SessionFixture[] = [1, 2, 3, 4].map((n) => ({
      createdAt: new Date(base - n * 60_000),
      expiresAt: new Date(base + 24 * 3600_000),
    }));
    const { userId, sessionIds } = await createUserWithSessions([
      ...active,
      { createdAt: new Date(base - 10 * 60_000), expiresAt: new Date(base + 3600_000), revokedAt: new Date(base - 60_000) },
      { createdAt: new Date(base - 11 * 60_000), expiresAt: new Date(base - 60_000) },
    ]);
    const other = await createUserWithSessions([
      { createdAt: new Date(base - 60_000), expiresAt: new Date(base + 3600_000) },
      { createdAt: new Date(base - 120_000), expiresAt: new Date(base - 60_000), revokedAt: new Date(base - 30_000) },
    ]);

    const result = await cleanupSessions(prisma, { now, keepActivePerUser: 2 });
    expect(result).toMatchObject({ dryRun: false, revoked: 2, expired: 1, overflow: 2, total: 5, deleted: 5 });

    const remaining = await prisma.session.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }],
      select: { id: true },
    });
    // 仅保留最近 2 条有效会话（active[0]、active[1]）
    expect(remaining.map((item) => item.id)).toEqual(sessionIds.slice(0, 2));

    // 其他用户：有效会话保留，已撤销会话被清理
    const otherRemaining = await prisma.session.findMany({ where: { userId: other.userId }, select: { id: true } });
    expect(otherRemaining.map((item) => item.id)).toEqual([other.sessionIds[0]]);

    // 幂等：再次运行没有可清理的会话
    const again = await cleanupSessions(prisma, { now, keepActivePerUser: 2 });
    expect(again).toMatchObject({ revoked: 0, expired: 0, overflow: 0, total: 0, deleted: 0, overflowUsers: [] });
  });

  it('默认每用户保留最近 50 条有效会话（与 /auth/sessions 展示上限一致），清理更早的 2 条', async () => {
    expect(SESSION_CLEANUP_DEFAULT_KEEP_ACTIVE).toBe(50);
    const now = new Date();
    const base = now.getTime();
    const sessions: SessionFixture[] = Array.from({ length: 52 }, (_, index) => ({
      createdAt: new Date(base - index * 60_000), // index 0 最新
      expiresAt: new Date(base + 24 * 3600_000),
    }));
    const { userId, sessionIds } = await createUserWithSessions(sessions);

    const result = await cleanupSessions(prisma, { now });
    expect(result).toMatchObject({ keepActivePerUser: 50, revoked: 0, expired: 0, overflow: 2, total: 2, deleted: 2 });
    expect(result.overflowUsers).toEqual([{ userId, active: 52, removed: 2 }]);

    const remaining = await prisma.session.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }], select: { id: true } });
    expect(remaining).toHaveLength(50);
    expect(remaining.map((item) => item.id)).toEqual(sessionIds.slice(0, 50));
  });

  it('keepActivePerUser 小于 1 时按 1 处理（至少保留最新 1 条有效会话）', async () => {
    const now = new Date();
    const base = now.getTime();
    const { userId, sessionIds } = await createUserWithSessions(
      [1, 2].map((n) => ({ createdAt: new Date(base - n * 60_000), expiresAt: new Date(base + 3600_000) })),
    );
    const result = await cleanupSessions(prisma, { now, keepActivePerUser: 0 });
    expect(result.keepActivePerUser).toBe(1);
    // 该保留数对所有用户生效，其他测试用户也可能有会话被清理；此处只精确断言本用例用户的结果
    expect(result.overflowUsers.find((item) => item.userId === userId)).toEqual({ userId, active: 2, removed: 1 });
    expect(result.deleted).toBe(result.total);
    const remaining = await prisma.session.findMany({ where: { userId }, select: { id: true } });
    expect(remaining.map((item) => item.id)).toEqual([sessionIds[0]]);
  });
});
