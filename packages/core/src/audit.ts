import type { Prisma, PrismaClient } from '@mfaa/db';

export type DbClient = PrismaClient | Prisma.TransactionClient;

export interface AuditInput {
  workspaceId?: string | null;
  actorUserId?: string | null;
  actorType?: 'USER' | 'ADMIN' | 'SYSTEM';
  action: string;
  resourceType: string;
  resourceId?: string | null;
  requestId?: string | null;
  ipHash?: string | null;
  /** 仅存放脱敏后的元数据：不写密码、Token、完整提示词等敏感原文。 */
  meta?: Record<string, unknown>;
}

export async function writeAudit(db: DbClient, input: AuditInput): Promise<void> {
  await db.auditLog.create({
    data: {
      workspaceId: input.workspaceId ?? null,
      actorUserId: input.actorUserId ?? null,
      actorType: input.actorType ?? 'USER',
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      requestId: input.requestId ?? null,
      ipHash: input.ipHash ?? null,
      metaJson: input.meta ? JSON.stringify(input.meta) : null,
    },
  });
}
