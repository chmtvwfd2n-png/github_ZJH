import type {
  PlanDto,
  UserDto,
  WorkspaceSummaryDto,
  WorkspaceDetailDto,
} from '@mfaa/contracts';
import type { CreditAccount, Subscription, SubscriptionPlan, User, Workspace, Membership } from '@mfaa/db';

export type MembershipRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export function parseFeatures(featuresJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(featuresJson);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
      return parsed;
    }
  } catch {
    // 忽略损坏的历史数据，返回空列表
  }
  return [];
}

export function toPlanDto(plan: SubscriptionPlan): PlanDto {
  return {
    id: plan.id,
    code: plan.code,
    name: plan.name,
    description: plan.description,
    priceCents: plan.priceCents,
    monthlyCredits: plan.monthlyCredits,
    storageQuotaMb: plan.storageQuotaMb,
    features: parseFeatures(plan.featuresJson),
    isActive: plan.isActive,
    sortOrder: plan.sortOrder,
  };
}

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    nickname: user.nickname,
    avatarKey: isAvatarKey(user.avatarKey) ? user.avatarKey : null,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
  };
}

function isAvatarKey(value: string | null): value is UserDto['avatarKey'] & string {
  return value === 'indigo' || value === 'violet' || value === 'ocean' || value === 'teal' || value === 'forest' || value === 'sunset' || value === 'rose' || value === 'slate';
}

function toRole(role: string): MembershipRole {
  return role === 'OWNER' || role === 'ADMIN' ? role : 'MEMBER';
}

export interface MembershipWithWorkspace extends Membership {
  workspace: Workspace & {
    subscription: (Subscription & { plan: SubscriptionPlan }) | null;
    creditAccount: CreditAccount | null;
  };
}

export function toWorkspaceSummary(membership: MembershipWithWorkspace): WorkspaceSummaryDto {
  const { workspace } = membership;
  const plan = workspace.subscription?.plan;
  if (!plan) {
    throw new Error(`Workspace ${workspace.id} has no subscription plan`);
  }
  return {
    id: workspace.id,
    name: workspace.name,
    ownerId: workspace.ownerId,
    role: toRole(membership.role),
    storageQuotaMb: workspace.storageQuotaMb,
    plan: toPlanDto(plan),
    creditsAvailable: workspace.creditAccount?.available ?? 0,
    createdAt: workspace.createdAt.toISOString(),
  };
}

export function toWorkspaceDetail(membership: MembershipWithWorkspace): WorkspaceDetailDto {
  const summary = toWorkspaceSummary(membership);
  const { workspace } = membership;
  const subscription = workspace.subscription;
  if (!subscription) {
    throw new Error(`Workspace ${workspace.id} has no subscription`);
  }
  return {
    ...summary,
    status: workspace.status,
    subscription: {
      id: subscription.id,
      status: subscription.status,
      periodStart: subscription.periodStart.toISOString(),
      periodEnd: subscription.periodEnd.toISOString(),
    },
  };
}
