import { ERROR_CODES, FREE_PLAN_CODE } from '@mfaa/contracts';
import type { Prisma } from '@mfaa/db';

import { writeAudit } from './audit';
import type { AuditContext } from './config';
import { AppError } from './errors';

export interface ProvisionWorkspaceInput {
  ownerId: string;
  name: string;
  source: 'register' | 'create';
  audit: AuditContext;
}

/**
 * 在调用方事务内创建个人/新工作空间：
 * 工作空间 + OWNER 成员 + 免费套餐订阅 + 额度账户 + 初始赠送流水 + 审计日志，全部原子完成。
 */
export async function provisionWorkspace(
  tx: Prisma.TransactionClient,
  input: ProvisionWorkspaceInput,
): Promise<{ workspaceId: string }> {
  const freePlan = await tx.subscriptionPlan.findUnique({ where: { code: FREE_PLAN_CODE } });
  if (!freePlan) {
    throw new AppError(ERROR_CODES.PLAN_NOT_CONFIGURED, 500, '系统套餐尚未初始化，请先运行数据库 seed');
  }

  const workspace = await tx.workspace.create({
    data: {
      name: input.name.slice(0, 40),
      ownerId: input.ownerId,
      storageQuotaMb: freePlan.storageQuotaMb,
    },
  });

  await tx.membership.create({
    data: { workspaceId: workspace.id, userId: input.ownerId, role: 'OWNER' },
  });

  const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await tx.subscription.create({
    data: { workspaceId: workspace.id, planId: freePlan.id, status: 'ACTIVE', periodEnd },
  });

  const initialCredits = freePlan.monthlyCredits;
  const account = await tx.creditAccount.create({
    data: { workspaceId: workspace.id, available: initialCredits },
  });

  await tx.creditLedger.create({
    data: {
      workspaceId: workspace.id,
      userId: input.ownerId,
      type: 'GRANT',
      amount: initialCredits,
      balanceAfter: account.available,
      idempotencyKey: `workspace:${workspace.id}:grant:init`,
      note: input.source === 'register' ? '注册赠送额度' : '新建工作空间赠送额度',
    },
  });

  await writeAudit(tx, {
    workspaceId: workspace.id,
    actorUserId: input.ownerId,
    action: 'workspace.create',
    resourceType: 'workspace',
    resourceId: workspace.id,
    requestId: input.audit.requestId,
    ipHash: input.audit.ipHash,
    meta: { source: input.source, plan: freePlan.code, initialGrant: initialCredits },
  });

  return { workspaceId: workspace.id };
}
