'use client';

import {
  ACCOUNT_DELETE_CONFIRM_TEXT,
  accountDeleteSchema,
  profileUpdateSchema,
  workspaceUpdateSchema,
  type AvatarKey,
  type SessionDto,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Download, KeyRound, MonitorSmartphone, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';

import { useWorkspace } from '@/components/layout/workspace-context';
import { AvatarPicker, UserAvatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, FormError } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import { exportAccountData } from '@/lib/download';
import { describeUserAgent, formatDateTime } from '@/lib/format';
import {
  useDeleteAccount,
  useRevokeSession,
  useSessions,
  useUpdateProfile,
  useUpdateWorkspace,
} from '@/lib/queries';

/** 登录设备列表默认最多展示的会话数，其余通过“显示其余 N 个设备”展开（避免大量历史会话撑长页面与键盘 Tab 路径） */
const VISIBLE_SESSIONS_COLLAPSED = 5;

const ROLE_LABELS: Record<string, string> = {
  OWNER: '所有者',
  ADMIN: '管理员',
  MEMBER: '成员',
};

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-4 md:space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">设置</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">管理个人资料、当前工作空间、登录设备与账户数据。</p>
      </header>
      <ProfileSection />
      <WorkspaceSection />
      <SessionsSection />
      <DataSection />
      <DangerZone />
    </div>
  );
}

function ProfileSection() {
  const { me } = useWorkspace();
  const { toast } = useToast();
  const updateProfile = useUpdateProfile();
  const [nickname, setNickname] = useState(me.user.nickname);
  const [avatarKey, setAvatarKey] = useState<AvatarKey | null>(me.user.avatarKey);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNickname(me.user.nickname);
    setAvatarKey(me.user.avatarKey);
  }, [me.user.nickname, me.user.avatarKey]);

  const dirty = nickname.trim() !== me.user.nickname || avatarKey !== me.user.avatarKey;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const parsed = profileUpdateSchema.safeParse({ nickname, avatarKey });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setError(null);
    try {
      await updateProfile.mutateAsync(parsed.data);
      toast({ title: '个人资料已保存', variant: 'success' });
    } catch (err) {
      setError(errorMessage(err, '保存失败，请稍后重试'));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserRound className="h-4 w-4 text-primary" aria-hidden="true" />
          个人资料
        </CardTitle>
        <CardDescription>头像为原创预设渐变样式；昵称与头像会展示在工作空间的成员列表中。</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
          <FormError message={error} />
          <div className="flex flex-wrap items-center gap-4">
            <UserAvatar nickname={nickname || me.user.nickname} avatarKey={avatarKey} size="lg" />
            <div className="min-w-0">
              <p className="text-base font-semibold text-foreground">{nickname.trim() || me.user.nickname}</p>
              <p className="truncate text-sm text-muted-foreground">{me.user.email}</p>
              <p className="mt-1 text-xs text-muted-foreground">注册于 {formatDateTime(me.user.createdAt)}</p>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="profile-nickname">昵称</Label>
            <Input
              id="profile-nickname"
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              maxLength={24}
              autoComplete="nickname"
              placeholder="请输入昵称"
              aria-invalid={error ? true : undefined}
            />
            <p className="text-xs text-muted-foreground">1–24 个字符。</p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">头像</p>
            <AvatarPicker value={avatarKey} onChange={setAvatarKey} nickname={nickname || me.user.nickname} disabled={updateProfile.isPending} />
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button type="submit" loading={updateProfile.isPending} disabled={!dirty}>
              保存资料
            </Button>
            {!dirty ? <span className="text-xs text-muted-foreground">当前没有未保存的修改</span> : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function WorkspaceSection() {
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const updateWorkspace = useUpdateWorkspace(workspace.id);
  const [name, setName] = useState(workspace.name);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(workspace.name);
    setError(null);
  }, [workspace.id, workspace.name]);

  const canEdit = workspace.role === 'OWNER' || workspace.role === 'ADMIN';
  const dirty = name.trim() !== workspace.name;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canEdit) {
      return;
    }
    const parsed = workspaceUpdateSchema.safeParse({ name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请检查工作空间名称');
      return;
    }
    setError(null);
    try {
      await updateWorkspace.mutateAsync(parsed.data);
      toast({ title: '工作空间名称已更新', variant: 'success' });
    } catch (err) {
      setError(errorMessage(err, '保存失败，请稍后重试'));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />
          当前工作空间
        </CardTitle>
        <CardDescription>当前操作的工作空间：{workspace.name}。切换工作空间请使用左侧导航顶部的工作空间菜单。</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Badge variant="secondary">我的角色：{ROLE_LABELS[workspace.role] ?? workspace.role}</Badge>
          <Badge variant="outline">套餐：{workspace.plan.name}</Badge>
          <Badge variant="outline">存储配额：{workspace.storageQuotaMb >= 1024 ? `${(workspace.storageQuotaMb / 1024).toFixed(0)} GB` : `${workspace.storageQuotaMb} MB`}</Badge>
        </div>
        <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
          <FormError message={error} />
          <div className="space-y-2">
            <Label htmlFor="workspace-rename">工作空间名称</Label>
            <Input
              id="workspace-rename"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={40}
              disabled={!canEdit}
              aria-invalid={error ? true : undefined}
            />
            <p className="text-xs text-muted-foreground">
              {canEdit ? '1–40 个字符；仅所有者与管理员可修改（当前阶段仅支持所有者）。' : '只有工作空间所有者或管理员可以修改名称。'}
            </p>
          </div>
          <Button type="submit" loading={updateWorkspace.isPending} disabled={!canEdit || !dirty}>
            保存名称
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function SessionsSection() {
  const sessions = useSessions();
  const revoke = useRevokeSession();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const allSessions = sessions.data?.items ?? [];
  const hasMoreSessions = allSessions.length > VISIBLE_SESSIONS_COLLAPSED;
  const visibleSessions = showAllSessions ? allSessions : allSessions.slice(0, VISIBLE_SESSIONS_COLLAPSED);
  const hiddenSessionCount = allSessions.length - visibleSessions.length;

  const handleRevoke = async (session: SessionDto): Promise<void> => {
    setRevokingId(session.id);
    try {
      const result = await revoke.mutateAsync(session.id);
      if (result.revokedCurrent) {
        queryClient.clear();
        router.replace('/login');
        return;
      }
      toast({ title: '该设备已下线', variant: 'success' });
    } catch (err) {
      toast({ title: '操作失败', description: errorMessage(err), variant: 'error' });
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MonitorSmartphone className="h-4 w-4 text-primary" aria-hidden="true" />
          登录设备与会话
        </CardTitle>
        <CardDescription>每个会话对应一次登录。发现不认识的设备时，请立即将其下线；吊销后该会话的 Cookie 立即失效。</CardDescription>
      </CardHeader>
      <CardContent>
        {sessions.isPending ? (
          <div className="space-y-2" aria-busy="true">
            {Array.from({ length: 2 }).map((_, index) => (
              <Skeleton key={index} className="h-16 w-full" />
            ))}
          </div>
        ) : sessions.isError || !sessions.data ? (
          <ErrorState
            title="会话列表加载失败"
            description={sessions.error instanceof Error ? sessions.error.message : '请稍后重试。'}
            onRetry={() => void sessions.refetch()}
            retrying={sessions.isFetching}
          />
        ) : sessions.data.items.length === 0 ? (
          <EmptyState icon={MonitorSmartphone} title="暂无有效会话" description="请重新登录后查看。" />
        ) : (
          <>
            <ul id="session-list" className="divide-y divide-border">
              {visibleSessions.map((session) => (
                <li key={session.id} className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground">{describeUserAgent(session.userAgent)}</span>
                      {session.isCurrent ? <Badge variant="success">当前会话</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      登录于 {formatDateTime(session.createdAt)} · 有效期至 {formatDateTime(session.expiresAt)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full shrink-0 sm:w-auto"
                    loading={revokingId === session.id}
                    disabled={revokingId !== null && revokingId !== session.id}
                    onClick={() => void handleRevoke(session)}
                  >
                    {session.isCurrent ? '退出当前设备' : '下线该设备'}
                  </Button>
                </li>
              ))}
            </ul>
            {hasMoreSessions ? (
              <div className="mt-3 border-t border-border pt-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-expanded={showAllSessions}
                  aria-controls="session-list"
                  onClick={() => setShowAllSessions((value) => !value)}
                >
                  {showAllSessions ? '收起设备列表' : `显示其余 ${hiddenSessionCount} 个设备（共 ${allSessions.length} 个）`}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function DataSection() {
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);

  const handleExport = async (): Promise<void> => {
    setExporting(true);
    try {
      await exportAccountData();
      toast({ title: '账户数据导出已开始', description: '已生成 JSON 文件并交由浏览器下载。', variant: 'success' });
    } catch (err) {
      toast({ title: '导出失败', description: errorMessage(err), variant: 'error' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
          数据与隐私
        </CardTitle>
        <CardDescription>你可以随时导出自己的账户数据，或查看隐私政策与用户协议（占位草案）。</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">导出账户数据</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              包含个人资料、工作空间、素材元数据、作品、任务输入与结果元数据、额度流水和授权记录；不包含密码、令牌、存储密钥或原始媒体文件。
            </p>
          </div>
          <Button type="button" variant="outline" className="shrink-0" loading={exporting} onClick={() => void handleExport()}>
            {!exporting ? <Download className="h-4 w-4" aria-hidden="true" /> : null}
            导出 JSON
          </Button>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <Link href="/legal/privacy" className="text-primary underline-offset-4 hover:underline">
            查看隐私政策（占位）
          </Link>
          <Link href="/legal/terms" className="text-primary underline-offset-4 hover:underline">
            查看用户协议（占位）
          </Link>
          <Link href="/help#compliance" className="text-primary underline-offset-4 hover:underline">
            授权与合规说明
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

function DangerZone() {
  const deleteAccount = useDeleteAccount();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPassword('');
      setConfirm('');
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const parsed = accountDeleteSchema.safeParse({ password, confirm });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setError(null);
    try {
      await deleteAccount.mutateAsync(parsed.data);
      setOpen(false);
      queryClient.clear();
      router.replace('/login?deleted=1');
    } catch (err) {
      setError(errorMessage(err, '注销失败，请稍后重试'));
    }
  };

  const confirmed = confirm === ACCOUNT_DELETE_CONFIRM_TEXT && password.length > 0;

  return (
    <Card className="border-destructive/25">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-destructive">
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          注销账户
        </CardTitle>
        <CardDescription>注销后无法恢复，请谨慎操作。</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-muted-foreground md:text-sm">
          <li>所有设备上的登录会话立即失效，当前密码不能再登录。</li>
          <li>邮箱与昵称将被假名化，你上传的素材与创建的作品将被软删除。</li>
          <li>你拥有的工作空间将被归档；额度流水、授权记录与审计日志按合规要求保留，不再用于营销。</li>
        </ul>
        <Button type="button" variant="destructive" onClick={() => setOpen(true)}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          注销我的账户
        </Button>
      </CardContent>

      <Dialog open={open} onOpenChange={(next) => (deleteAccount.isPending ? undefined : setOpen(next))}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>确认注销账户</DialogTitle>
            <DialogDescription>
              此操作不可撤销。请输入当前密码，并输入“{ACCOUNT_DELETE_CONFIRM_TEXT}”以确认。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
            <FormError message={error} />
            <div className="space-y-2">
              <Label htmlFor="delete-password">当前密码</Label>
              <Input
                id="delete-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="请输入当前密码"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="delete-confirm">确认文本</Label>
              <Input
                id="delete-confirm"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder={`请输入“${ACCOUNT_DELETE_CONFIRM_TEXT}”`}
                autoComplete="off"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={deleteAccount.isPending}>
                取消
              </Button>
              <Button type="submit" variant="destructive" loading={deleteAccount.isPending} disabled={!confirmed}>
                确认注销
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
