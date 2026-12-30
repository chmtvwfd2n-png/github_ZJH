// 仅用于本地开发 / E2E 验收：清空演示账号（demo@mfaa.local）名下工作空间的业务数据并把额度恢复为初始赠送额度。
// - 作用范围仅限演示账号所在的成员工作空间：素材、作品、任务、结果、事件、额度流水（保留 GRANT）与审计日志
// - 保留会话（浏览器登录态不失效）与协议同意记录（TERMS / PRIVACY）
// - 尽力删除被删除素材 / 任务结果引用到的本地存储文件（不删除其他账号的文件）
// - 恢复演示账号昵称 / 头像与种子工作空间名称默认值（与 packages/contracts/src/account.ts 的 DEMO_ACCOUNT、seed.ts 保持一致）
// - 若演示账号已被 E2E 的“注销账户”破坏性用例注销（邮箱假名化为 deleted+<id>@deleted.invalid、status=DELETED、工作空间归档），
//   则恢复演示账号默认邮箱 / 昵称 / 头像 / 演示密码（Demo12345!，与 seed.ts 一致）并把其拥有的工作空间恢复为 ACTIVE
// - 拒绝在非本地 SQLite（DATABASE_URL 不以 file: 开头）上执行
// 用法：pnpm e2e:reset
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const DEMO_EMAIL = 'demo@mfaa.local';
const DEMO_NICKNAME = '演示用户';
const DEMO_AVATAR_KEY = 'indigo';
const DEMO_WORKSPACE_NAME = '演示工作空间';
// 与 seed.ts / README 中公开的本地演示账号密码保持一致
const DEMO_PASSWORD = 'Demo12345!';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** 查找演示账号；若已被注销（E2E 破坏性用例）则按唯一匹配恢复为默认状态 */
async function findOrRestoreDemoUser(prisma) {
  const user = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true, nickname: true, avatarKey: true } });
  if (user) {
    return { user, restoredDeletedAccount: false };
  }
  // 注销后该用户邮箱变为 deleted+<id>@deleted.invalid、status=DELETED，且其种子工作空间仍保留名称“演示工作空间”
  const deletedUsers = await prisma.user.findMany({
    where: { status: 'DELETED', deletedAt: { not: null } },
    select: {
      id: true,
      email: true,
      ownedWorkspaces: { select: { id: true, name: true, status: true } },
    },
  });
  const candidates = deletedUsers.filter(
    (item) =>
      item.email === `deleted+${item.id}@deleted.invalid` &&
      item.ownedWorkspaces.some((workspace) => workspace.name === DEMO_WORKSPACE_NAME),
  );
  if (candidates.length !== 1) {
    return { user: null, restoredDeletedAccount: false };
  }
  const candidate = candidates[0];
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: candidate.id },
      data: {
        email: DEMO_EMAIL,
        passwordHash,
        nickname: DEMO_NICKNAME,
        avatarKey: DEMO_AVATAR_KEY,
        status: 'ACTIVE',
        deletedAt: null,
      },
    });
    await tx.workspace.updateMany({
      where: { ownerId: candidate.id, status: 'ARCHIVED' },
      data: { status: 'ACTIVE', deletedAt: null },
    });
  });
  return {
    user: { id: candidate.id, nickname: DEMO_NICKNAME, avatarKey: DEMO_AVATAR_KEY },
    restoredDeletedAccount: true,
  };
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL ?? '';
  if (!databaseUrl.startsWith('file:')) {
    console.error('[e2e-reset] 仅支持本地 SQLite（DATABASE_URL 以 file: 开头），已拒绝执行');
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const { user, restoredDeletedAccount } = await findOrRestoreDemoUser(prisma);
    if (!user) {
      console.log('[e2e-reset] 未找到演示账号 demo@mfaa.local，无需重置');
      return;
    }
    if (restoredDeletedAccount) {
      console.log('[e2e-reset] 检测到演示账号已被注销：已恢复默认邮箱/昵称/头像/演示密码，并恢复工作空间为 ACTIVE');
    }
    const memberships = await prisma.membership.findMany({ where: { userId: user.id }, select: { workspaceId: true } });
    const workspaceIds = memberships.map((item) => item.workspaceId);
    // 仅恢复演示账号最早创建的种子工作空间名称（不触碰其他自建工作空间）
    const seedWorkspace = await prisma.workspace.findFirst({
      where: { ownerId: user.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true },
    });
    if (workspaceIds.length === 0) {
      console.log('[e2e-reset] 演示账号没有工作空间，无需重置');
      return;
    }

    const [assets, results, works, jobs] = await Promise.all([
      prisma.asset.findMany({ where: { workspaceId: { in: workspaceIds } }, select: { id: true, storageKey: true, thumbnailKey: true } }),
      prisma.generationResult.findMany({ where: { workspaceId: { in: workspaceIds } }, select: { storageKey: true, thumbnailKey: true } }),
      prisma.work.findMany({ where: { workspaceId: { in: workspaceIds } }, select: { id: true } }),
      prisma.generationJob.findMany({ where: { workspaceId: { in: workspaceIds } }, select: { id: true } }),
    ]);
    const assetIds = assets.map((item) => item.id);
    const workIds = works.map((item) => item.id);
    const jobIds = jobs.map((item) => item.id);
    const storageKeys = new Set();
    for (const item of [...assets, ...results]) {
      if (item.storageKey) {
        storageKeys.add(item.storageKey);
      }
      if (item.thumbnailKey) {
        storageKeys.add(item.thumbnailKey);
      }
    }

    const restored = await prisma.$transaction(async (tx) => {
      await tx.workItem.deleteMany({ where: { workId: { in: workIds } } });
      await tx.work.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
      await tx.generationResult.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
      await tx.jobEvent.deleteMany({ where: { jobId: { in: jobIds } } });
      await tx.providerInvocation.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
      await tx.moderationRecord.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
      await tx.consentRecord.deleteMany({
        where: { workspaceId: { in: workspaceIds }, type: { notIn: ['TERMS', 'PRIVACY'] } },
      });
      await tx.generationJob.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
      await tx.assetTag.deleteMany({ where: { assetId: { in: assetIds } } });
      await tx.asset.deleteMany({ where: { workspaceId: { in: workspaceIds } } });
      await tx.auditLog.deleteMany({
        where: { OR: [{ workspaceId: { in: workspaceIds } }, { actorUserId: user.id }] },
      });

      const credits = [];
      for (const workspaceId of workspaceIds) {
        const grants = await tx.creditLedger.findMany({
          where: { workspaceId, type: 'GRANT' },
          orderBy: { createdAt: 'asc' },
          select: { id: true, amount: true },
        });
        const total = grants.reduce((sum, grant) => sum + grant.amount, 0);
        await tx.creditLedger.deleteMany({ where: { workspaceId, type: { not: 'GRANT' } } });
        if (grants[0]) {
          await tx.creditLedger.update({ where: { id: grants[0].id }, data: { balanceAfter: total } });
        }
        await tx.creditAccount.update({ where: { workspaceId }, data: { available: total } });
        credits.push(total);
      }
      let restoredProfile = false;
      if (user.nickname !== DEMO_NICKNAME || user.avatarKey !== DEMO_AVATAR_KEY) {
        await tx.user.update({ where: { id: user.id }, data: { nickname: DEMO_NICKNAME, avatarKey: DEMO_AVATAR_KEY } });
        restoredProfile = true;
      }
      if (seedWorkspace && seedWorkspace.name !== DEMO_WORKSPACE_NAME) {
        await tx.workspace.update({ where: { id: seedWorkspace.id }, data: { name: DEMO_WORKSPACE_NAME } });
        restoredProfile = true;
      }
      return { credits, restoredProfile };
    });

    const storageDir = path.resolve(repoRoot, process.env.LOCAL_STORAGE_DIR?.trim() || 'data/uploads');
    let removedFiles = 0;
    for (const key of storageKeys) {
      const target = path.resolve(storageDir, key);
      if (!target.startsWith(storageDir + path.sep)) {
        continue;
      }
      if (existsSync(target)) {
        await rm(target, { force: true });
        removedFiles += 1;
      }
    }

    console.log(
      `[e2e-reset] 已重置演示账号数据：工作空间 ${workspaceIds.length} 个，删除素材 ${assets.length}、作品 ${works.length}、任务 ${jobs.length}、结果 ${results.length}，清理文件 ${removedFiles} 个，恢复额度 ${restored.credits.join('/')} 点，恢复默认资料${restored.restoredProfile ? '（昵称/头像/工作空间名称）' : '（无需变更）'}${restoredDeletedAccount ? '，并恢复已注销的演示账号' : ''}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('[e2e-reset] 失败：', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
