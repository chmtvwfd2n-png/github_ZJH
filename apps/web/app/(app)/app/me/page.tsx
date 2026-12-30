'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  ChevronRight,
  CircleHelp,
  Coins,
  HardDrive,
  LogOut,
  Settings,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { useWorkspace } from '@/components/layout/workspace-context';
import { UserAvatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { formatBytes, formatCredits } from '@/lib/format';
import { useLogout, useWorkspaceUsage } from '@/lib/queries';

const LINKS = [
  { href: '/app/plans', label: '额度与套餐', description: '查看额度流水与套餐（支付未开放）', icon: Wallet },
  { href: '/app/settings', label: '个人设置', description: '头像昵称、工作空间、登录设备、数据导出', icon: Settings },
  { href: '/help', label: '帮助中心', description: '新手教程、常见问题、授权与合规', icon: CircleHelp },
  { href: '/legal/privacy', label: '隐私政策', description: '占位草案，上线前需法务审核', icon: ShieldCheck },
  { href: '/legal/terms', label: '用户协议', description: '占位草案，上线前需法务审核', icon: BookOpen },
] as const;

export default function MePage() {
  const { me, workspace } = useWorkspace();
  const usage = useWorkspaceUsage(workspace.id);
  const logout = useLogout();
  const queryClient = useQueryClient();
  const router = useRouter();

  const handleLogout = async (): Promise<void> => {
    try {
      await logout.mutateAsync();
    } catch {
      // 忽略网络错误，本地状态仍然清理
    }
    queryClient.clear();
    router.replace('/login');
  };

  const storagePercent =
    usage.data && usage.data.storageQuotaBytes > 0
      ? Math.round((usage.data.storageUsedBytes / usage.data.storageQuotaBytes) * 100)
      : 0;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Card className="overflow-hidden">
        <div className="bg-brand-soft px-5 pb-5 pt-6">
          <div className="flex items-center gap-4">
            <UserAvatar nickname={me.user.nickname} avatarKey={me.user.avatarKey} size="lg" />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-semibold text-foreground">{me.user.nickname}</h1>
              <p className="truncate text-sm text-muted-foreground">{me.user.email}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <Badge variant="secondary">{workspace.plan.name}</Badge>
                <Badge variant="outline" className="bg-card">
                  {workspace.name}
                </Badge>
              </div>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 divide-x divide-border p-4">
          <div className="pr-3">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Coins className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              可用额度
            </p>
            {usage.isPending ? (
              <Skeleton className="mt-2 h-7 w-20" />
            ) : usage.isError ? (
              <p className="mt-1 text-sm text-destructive">加载失败</p>
            ) : (
              <p className="mt-1 text-xl font-semibold text-foreground">{formatCredits(usage.data.creditsAvailable)} 点</p>
            )}
          </div>
          <div className="pl-4">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <HardDrive className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              存储空间
            </p>
            {usage.isPending ? (
              <Skeleton className="mt-2 h-7 w-24" />
            ) : usage.isError ? (
              <p className="mt-1 text-sm text-destructive">加载失败</p>
            ) : (
              <>
                <p className="mt-1 text-xl font-semibold text-foreground">{formatBytes(usage.data.storageUsedBytes)}</p>
                <p className="text-[11px] text-muted-foreground">共 {formatBytes(usage.data.storageQuotaBytes)}</p>
                <Progress value={usage.data.storageUsedBytes} max={usage.data.storageQuotaBytes} className="mt-1.5 h-1.5" label="存储空间使用量" />
              </>
            )}
          </div>
        </div>
        {!usage.isPending && !usage.isError && storagePercent >= 90 ? (
          <p className="px-4 pb-3 text-xs text-warning">存储空间已使用 {storagePercent}%，请清理不再需要的素材。</p>
        ) : null}
      </Card>

      <Card className="overflow-hidden">
        <ul className="divide-y divide-border">
          {LINKS.map(({ href, label, description, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex min-h-[60px] items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">{label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{description}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>

      <p className="px-1 text-center text-xs leading-relaxed text-muted-foreground">
        当前为 Mock 演示阶段，不调用真实第三方模型；AI Agent 能力尚未开放。
      </p>

      <Button
        type="button"
        variant="outline"
        size="lg"
        className="w-full text-destructive hover:bg-destructive-soft hover:text-destructive"
        loading={logout.isPending}
        onClick={() => void handleLogout()}
      >
        {!logout.isPending ? <LogOut className="h-4 w-4" aria-hidden="true" /> : null}
        退出登录
      </Button>
    </div>
  );
}
