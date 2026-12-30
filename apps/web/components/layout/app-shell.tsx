'use client';

import { PRODUCT, type AuthMeResponse } from '@mfaa/contracts';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Coins,
  HelpCircle,
  Lock,
  LogOut,
  Plus,
  Settings,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Fragment, useRef, useState, type ReactNode } from 'react';

import { BrandLockup, BrandMark } from '@/components/brand/logo';
import { NewWorkspaceDialog } from '@/components/layout/new-workspace-dialog';
import { ASSET_NAV, getPageLabel, MOBILE_BOTTOM_NAV, SIDEBAR_TOOLS } from '@/components/layout/nav';
import { ToolIcon } from '@/components/layout/tool-icon';
import { ToolPickerDialog } from '@/components/layout/tool-picker-dialog';
import { WorkspaceProvider, useWorkspace } from '@/components/layout/workspace-context';
import { UserAvatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/states';
import { formatCredits } from '@/lib/format';
import { useOnlineStatus } from '@/lib/hooks';
import { useLogout } from '@/lib/queries';
import { cn } from '@/lib/utils';

export function AppShell({ me, children }: { me: AuthMeResponse; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const logout = useLogout();
  const [pickerOpen, setPickerOpen] = useState(false);

  const handleLogout = async (): Promise<void> => {
    try {
      await logout.mutateAsync();
    } catch {
      // 服务端不可达时也清空本地缓存并回到登录页
    }
    router.replace('/login');
  };

  if (me.workspaces.length === 0) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-6">
        <EmptyState
          title="还没有可用的工作空间"
          description="当前账号没有有效工作空间（可能已被归档或删除）。请退出后重新注册，或联系管理员。"
          action={
            <Button onClick={() => void handleLogout()} loading={logout.isPending}>
              退出登录
            </Button>
          }
          className="w-full max-w-md bg-card py-10"
        />
      </div>
    );
  }

  return (
    <WorkspaceProvider me={me}>
      <div className="min-h-dvh bg-background">
        {/* 跳过导航：键盘用户首次 Tab 即出现，激活后焦点直达主内容区（视觉隐藏，聚焦时以浮层显示） */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary focus:shadow-pop focus:outline-none focus:ring-2 focus:ring-ring"
        >
          跳到主要内容
        </a>
        <Sidebar onStartCreating={() => setPickerOpen(true)} />
        <MobileHeader pageLabel={getPageLabel(pathname)} isHome={pathname === '/app'} />

        <div className="md:pl-[76px] lg:pl-[248px]">
          <Topbar onLogout={handleLogout} loggingOut={logout.isPending} />
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-4 focus:outline-none md:px-6 md:pb-10 md:pt-6 lg:px-8 lg:pt-8"
          >
            {children}
          </main>
        </div>

        <MobileBottomNav />
        <ToolPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} />
      </div>
    </WorkspaceProvider>
  );
}

function WorkspaceSwitcher({ onNewWorkspace }: { onNewWorkspace: (trigger: HTMLElement | null) => void }) {
  const { me, workspace, setActiveWorkspaceId } = useWorkspace();
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          title={`当前工作空间：${workspace.name}`}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-2 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:justify-between lg:px-3"
        >
          <span className="sr-only">切换或新建工作空间：</span>
          <span className="hidden min-w-0 flex-1 lg:block">
            <span className="block truncate text-sm font-medium text-foreground">{workspace.name}</span>
            <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
              {workspace.plan.name} · {formatCredits(workspace.creditsAvailable)} 点
            </span>
          </span>
          <span
            aria-hidden="true"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-gradient text-sm font-semibold text-white lg:hidden"
          >
            {Array.from(workspace.name)[0] ?? '空'}
          </span>
          <ChevronsUpDown className="hidden h-4 w-4 shrink-0 text-muted-foreground lg:block" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>工作空间</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={workspace.id} onValueChange={setActiveWorkspaceId}>
          {me.workspaces.map((item) => (
            <DropdownMenuRadioItem key={item.id} value={item.id}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {item.plan.name} · {formatCredits(item.creditsAvailable)} 点
                </span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onNewWorkspace(triggerRef.current)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          新建工作空间
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NavLink({
  href,
  label,
  icon,
  active,
  hint,
  locked = false,
}: {
  href: string;
  label: string;
  icon: string;
  active: boolean;
  hint?: string;
  locked?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      title={hint ? `${label}（${hint}）` : label}
      className={cn(
        'relative flex h-10 items-center justify-center gap-2.5 rounded-xl px-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-9 lg:justify-start lg:px-3',
        active
          ? 'bg-primary/10 font-medium text-primary'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      <ToolIcon name={icon} className="h-[18px] w-[18px] shrink-0" />
      <span className="hidden min-w-0 flex-1 truncate lg:inline">{label}</span>
      {hint ? (
        <span className="hidden shrink-0 items-center gap-1 rounded-full bg-card px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground lg:inline-flex">
          {locked ? <Lock className="h-2.5 w-2.5" aria-hidden="true" /> : null}
          {hint}
        </span>
      ) : null}
      {hint ? (
        <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-warning lg:hidden" aria-hidden="true" />
      ) : null}
    </Link>
  );
}

function Sidebar({ onStartCreating }: { onStartCreating: () => void }) {
  const pathname = usePathname();
  const { setActiveWorkspaceId } = useWorkspace();
  const [newWorkspaceOpen, setNewWorkspaceOpen] = useState(false);
  // “新建工作空间”经菜单项打开，菜单项随即卸载；记录工作空间切换触发按钮，供弹窗关闭后归还焦点
  const newWorkspaceTriggerRef = useRef<HTMLElement | null>(null);

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[76px] flex-col border-r border-border bg-card px-3 py-3 md:flex lg:w-[248px] lg:px-4">
      <Link
        href="/app"
        className="mb-3 flex items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:justify-start lg:px-1"
      >
        <span className="sr-only">{PRODUCT.name} · 创作中心</span>
        <BrandMark className="h-9 w-9 lg:hidden" />
        <span className="hidden lg:inline-flex">
          <BrandLockup subtitle={PRODUCT.slogan} />
        </span>
      </Link>

      <div className="mb-2.5">
        <WorkspaceSwitcher
          onNewWorkspace={(trigger) => {
            newWorkspaceTriggerRef.current = trigger;
            setNewWorkspaceOpen(true);
          }}
        />
      </div>

      <Button
        variant="gradient"
        size="lg"
        className="mb-3 w-full px-0 lg:justify-start lg:px-4"
        onClick={onStartCreating}
        aria-label="开始新的创作"
        title="开始新的创作"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        <span className="hidden lg:inline">开始新的创作</span>
      </Button>

      <nav aria-label="主导航" className="scrollbar-none flex-1 space-y-1 overflow-y-auto pb-3">
        <NavLink href="/app" label="创作中心" icon="sparkles" active={pathname === '/app'} />

        <p className="hidden px-3 pb-1 pt-3 text-[11px] font-medium text-muted-foreground lg:block">AI 工具</p>
        <div className="my-2 h-px bg-border lg:hidden" aria-hidden="true" />
        {SIDEBAR_TOOLS.map((tool) => {
          const hint = tool.availability === 'available' ? undefined : tool.availability === 'gated' ? '需授权' : '即将';
          return (
            <NavLink
              key={tool.key}
              href={tool.route}
              label={tool.name}
              icon={tool.icon}
              active={pathname === tool.route}
              hint={hint}
              locked={tool.availability === 'gated'}
            />
          );
        })}

        <p className="hidden px-3 pb-1 pt-3 text-[11px] font-medium text-muted-foreground lg:block">资产与记录</p>
        <div className="my-2 h-px bg-border lg:hidden" aria-hidden="true" />
        {ASSET_NAV.map((item) => (
          <NavLink key={item.href} href={item.href} label={item.label} icon={item.icon} active={pathname === item.href} hint={item.hint} />
        ))}
      </nav>

      <div className="mt-auto space-y-1 border-t border-border pt-2.5">
        <NavLink href="/app/plans" label="额度与套餐" icon="wallet" active={pathname === '/app/plans'} />
        <NavLink href="/app/settings" label="设置" icon="settings" active={pathname === '/app/settings'} />
        <NavLink href="/help" label="帮助中心" icon="help" active={pathname.startsWith('/help')} />
      </div>

      <NewWorkspaceDialog
        open={newWorkspaceOpen}
        onOpenChange={setNewWorkspaceOpen}
        onCreated={(workspaceId) => setActiveWorkspaceId(workspaceId)}
        restoreFocusRef={newWorkspaceTriggerRef}
      />
    </aside>
  );
}

function Topbar({ onLogout, loggingOut }: { onLogout: () => Promise<void>; loggingOut: boolean }) {
  const { me, workspace } = useWorkspace();
  const pathname = usePathname();
  const router = useRouter();
  const online = useOnlineStatus();
  const crumbs = ['工作空间', workspace.name, getPageLabel(pathname)];

  return (
    <header className="sticky top-0 z-30 hidden h-14 items-center justify-between gap-4 border-b border-border bg-background/90 px-6 backdrop-blur md:flex lg:px-8">
      <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        {crumbs.map((crumb, index) => (
          <Fragment key={`${crumb}-${index}`}>
            {index > 0 ? <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
            <span className={cn('truncate', index === crumbs.length - 1 && 'font-medium text-foreground')}>{crumb}</span>
          </Fragment>
        ))}
      </nav>

      <div className="flex shrink-0 items-center gap-2">
        <span
          title={online ? '网络连接正常' : '当前处于离线状态'}
          className="inline-flex items-center gap-1.5 px-1 text-xs text-muted-foreground"
        >
          <span className={cn('h-2 w-2 rounded-full', online ? 'bg-success' : 'bg-muted-foreground')} aria-hidden="true" />
          {online ? '在线' : '离线'}
        </span>

        {me.meta.engineMode === 'mock' ? (
          <Badge variant="demo" title="当前为 Mock 演示阶段，不调用真实 AI 供应商">
            模拟引擎 · Mock
          </Badge>
        ) : (
          <Badge variant="success">真实服务</Badge>
        )}
        <Badge variant="outline" title="AI Agent 能力尚未开放，当前仅有工具目录与工作台">
          AI Agent · 即将开放
        </Badge>

        <Link
          href="/app/plans"
          aria-label={`可用额度 ${formatCredits(workspace.creditsAvailable)} 点，查看额度与套餐`}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Coins className="h-4 w-4 text-primary" aria-hidden="true" />
          <span>{formatCredits(workspace.creditsAvailable)} 点</span>
        </Link>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="ml-1 inline-flex items-center gap-2 rounded-full p-0.5 pr-1.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="sr-only">账户菜单：</span>
              <UserAvatar nickname={me.user.nickname} avatarKey={me.user.avatarKey} size="sm" />
              <span className="max-w-[88px] truncate text-sm font-medium text-foreground">{me.user.nickname}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <div className="px-2.5 py-2">
              <p className="truncate text-sm font-medium text-foreground">{me.user.nickname}</p>
              <p className="truncate text-xs text-muted-foreground">{me.user.email}</p>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => router.push('/app/settings')}>
              <Settings className="h-4 w-4" aria-hidden="true" />
              个人设置
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => router.push('/app/plans')}>
              <Wallet className="h-4 w-4" aria-hidden="true" />
              额度与套餐
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => router.push('/help')}>
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              帮助中心
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              destructive
              disabled={loggingOut}
              onSelect={(event) => {
                event.preventDefault();
                void onLogout();
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              {loggingOut ? '正在退出…' : '退出登录'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

function MobileHeader({ pageLabel, isHome }: { pageLabel: string; isHome: boolean }) {
  const { me, workspace } = useWorkspace();

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-card/95 px-4 backdrop-blur md:hidden">
      <div className="flex min-w-0 items-center gap-1">
        {!isHome ? (
          <Link
            href="/app"
            aria-label="返回创作中心"
            className="-ml-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
        ) : null}
        {isHome ? (
          <Link href="/app" className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <BrandMark className="h-8 w-8" />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-semibold text-foreground">{PRODUCT.mobileProductName}</span>
              <span className="truncate text-[11px] text-muted-foreground">{PRODUCT.slogan}</span>
            </span>
          </Link>
        ) : (
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-foreground">{pageLabel}</p>
            <p className="truncate text-[11px] text-muted-foreground">{workspace.name}</p>
          </div>
        )}
      </div>
      <Link
        href="/app/me"
        aria-label="账户中心"
        className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <UserAvatar nickname={me.user.nickname} avatarKey={me.user.avatarKey} size="sm" />
      </Link>
    </header>
  );
}

function MobileBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="底部导航"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur md:hidden"
    >
      <div className="safe-bottom grid grid-cols-4">
        {MOBILE_BOTTOM_NAV.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                active ? 'font-medium text-primary' : 'text-muted-foreground',
              )}
            >
              <ToolIcon name={item.icon} className={cn('h-5 w-5', active && 'stroke-[2.4]')} />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
