import { DEMO_ACCOUNT, FREE_PLAN_CODE, LEGAL_VERSIONS, PLAN_SEEDS } from '@mfaa/contracts';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

// 演示账号密码：仅用于本地/演示环境，README 中公开说明；生产请关闭 DEMO_MODE 并修改/删除演示账号。
const DEMO_PASSWORD = 'Demo12345!';

const prisma = new PrismaClient();

async function seedPlans(): Promise<void> {
  for (const plan of PLAN_SEEDS) {
    await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: {
        name: plan.name,
        description: plan.description,
        priceCents: plan.priceCents,
        monthlyCredits: plan.monthlyCredits,
        storageQuotaMb: plan.storageQuotaMb,
        featuresJson: JSON.stringify(plan.features),
        isActive: plan.isActive,
        sortOrder: plan.sortOrder,
      },
      create: {
        code: plan.code,
        name: plan.name,
        description: plan.description,
        priceCents: plan.priceCents,
        monthlyCredits: plan.monthlyCredits,
        storageQuotaMb: plan.storageQuotaMb,
        featuresJson: JSON.stringify(plan.features),
        isActive: plan.isActive,
        sortOrder: plan.sortOrder,
      },
    });
  }
  console.log(`[seed] plans ready: ${PLAN_SEEDS.map((p) => p.code).join(', ')}`);
}

async function seedDemoAccount(): Promise<void> {
  const freePlan = await prisma.subscriptionPlan.findUnique({ where: { code: FREE_PLAN_CODE } });
  if (!freePlan) {
    throw new Error('免费套餐未初始化，无法创建演示账号');
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { email: DEMO_ACCOUNT.email },
      update: {
        passwordHash,
        nickname: DEMO_ACCOUNT.nickname,
        status: 'ACTIVE',
        deletedAt: null,
      },
      create: {
        email: DEMO_ACCOUNT.email,
        passwordHash,
        nickname: DEMO_ACCOUNT.nickname,
        avatarKey: 'indigo',
        role: 'USER',
        status: 'ACTIVE',
      },
    });

    let workspace = await tx.workspace.findFirst({
      where: { ownerId: user.id, name: DEMO_ACCOUNT.workspaceName },
    });

    if (!workspace) {
      workspace = await tx.workspace.create({
        data: {
          name: DEMO_ACCOUNT.workspaceName,
          ownerId: user.id,
          storageQuotaMb: freePlan.storageQuotaMb,
        },
      });
      await tx.membership.create({
        data: { workspaceId: workspace.id, userId: user.id, role: 'OWNER' },
      });
      await tx.creditAccount.create({
        data: { workspaceId: workspace.id, available: 0 },
      });
      const periodEnd = new Date();
      periodEnd.setDate(periodEnd.getDate() + 30);
      await tx.subscription.create({
        data: { workspaceId: workspace.id, planId: freePlan.id, status: 'ACTIVE', periodEnd },
      });
      await tx.consentRecord.createMany({
        data: [
          {
            workspaceId: workspace.id,
            userId: user.id,
            type: 'TERMS',
            documentVersion: LEGAL_VERSIONS.terms,
            documentHash: `seed-terms-${LEGAL_VERSIONS.terms}`,
            statement: 'seed: 已同意用户协议（占位草案）',
          },
          {
            workspaceId: workspace.id,
            userId: user.id,
            type: 'PRIVACY',
            documentVersion: LEGAL_VERSIONS.privacy,
            documentHash: `seed-privacy-${LEGAL_VERSIONS.privacy}`,
            statement: 'seed: 已同意隐私政策（占位草案）',
          },
        ],
      });
    }

    // 幂等赠送初始额度：以 (workspaceId, idempotencyKey) 唯一约束保证只入账一次。
    const grantKey = 'seed:demo:grant:init';
    const existingGrant = await tx.creditLedger.findUnique({
      where: { workspaceId_idempotencyKey: { workspaceId: workspace.id, idempotencyKey: grantKey } },
    });
    if (!existingGrant) {
      const account = await tx.creditAccount.update({
        where: { workspaceId: workspace.id },
        data: { available: { increment: freePlan.monthlyCredits } },
      });
      await tx.creditLedger.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
          type: 'GRANT',
          amount: freePlan.monthlyCredits,
          balanceAfter: account.available,
          idempotencyKey: grantKey,
          note: '演示账号初始赠送额度',
        },
      });
    }
  });

  console.log(`[seed] demo account ready: ${DEMO_ACCOUNT.email} / ${DEMO_PASSWORD}`);
}

async function main(): Promise<void> {
  await seedPlans();
  await seedDemoAccount();
}

main()
  .catch((error) => {
    console.error('[seed] failed', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
