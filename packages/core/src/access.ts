import type { DbClient } from './audit';
import { errors } from './errors';
import type { MembershipWithWorkspace } from './mappers';

export const MEMBERSHIP_INCLUDE = {
  workspace: {
    include: {
      subscription: { include: { plan: true } },
      creditAccount: true,
    },
  },
} as const;

/** 校验工作空间成员关系；非成员与不存在统一返回 404，避免泄露资源是否存在。 */
export async function requireWorkspaceMembership(
  db: DbClient,
  userId: string,
  workspaceId: string,
): Promise<MembershipWithWorkspace> {
  const membership = await db.membership.findFirst({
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
