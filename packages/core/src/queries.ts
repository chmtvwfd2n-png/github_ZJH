import type { DbClient } from './audit';
import type { MembershipWithWorkspace } from './mappers';

/** 查询用户仍有效（未删除）的工作空间成员关系，附带套餐与额度账户。 */
export async function findUserMemberships(db: DbClient, userId: string): Promise<MembershipWithWorkspace[]> {
  const memberships = await db.membership.findMany({
    where: { userId, workspace: { deletedAt: null } },
    include: {
      workspace: {
        include: {
          subscription: { include: { plan: true } },
          creditAccount: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  return memberships.filter(
    (membership): membership is MembershipWithWorkspace =>
      membership.workspace.subscription !== null && membership.workspace.creditAccount !== null,
  );
}
