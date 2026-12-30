'use client';

import { WORK_TITLE_MAX_LENGTH, type WorkItemDto } from '@mfaa/contracts';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  Eye,
  FolderHeart,
  Pencil,
  Play,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';

import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { formatDateTime } from '@/lib/format';
import { buildRecreationHref } from '@/lib/jobs';
import { useDeleteWork, useUpdateWork, useWork } from '@/lib/queries';
import { cn } from '@/lib/utils';

/**
 * 作品详情：结果素材预览与下载、收藏、重命名、删除、再次创作（跳转来源工具页并预填原始参数）。
 */
export default function WorkDetailPage() {
  const params = useParams<{ id: string }>();
  const workId = typeof params.id === 'string' ? params.id : '';
  const { workspace } = useWorkspace();
  const router = useRouter();
  const { toast } = useToast();
  // 删除确认后先停用详情查询，避免删除成功后、路由跳转前对已删除作品再次请求（404）
  const [deleting, setDeleting] = useState(false);
  const workQuery = useWork(workspace.id, workId, { enabled: !deleting });
  const updateWork = useUpdateWork(workspace.id);
  const deleteWork = useDeleteWork(workspace.id);

  const [previewItem, setPreviewItem] = useState<WorkItemDto | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTitle, setRenameTitle] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const work = workQuery.data;

  useEffect(() => {
    setPreviewItem(null);
    setRenameOpen(false);
    setRenameError(null);
    setDeleteOpen(false);
    setDeleting(false);
  }, [workspace.id, workId]);

  const favoritePending = updateWork.isPending && updateWork.variables?.input.isFavorite !== undefined;
  const renamePending = updateWork.isPending && updateWork.variables?.input.title !== undefined;

  const handleToggleFavorite = async (): Promise<void> => {
    if (!work) {
      return;
    }
    try {
      await updateWork.mutateAsync({ workId: work.id, input: { isFavorite: !work.isFavorite } });
      toast({ title: work.isFavorite ? '已取消收藏' : '已收藏', variant: 'success' });
    } catch (error) {
      toast({ title: '操作失败', description: errorMessage(error, '请稍后重试'), variant: 'error' });
    }
  };

  const openRename = (): void => {
    if (!work) {
      return;
    }
    setRenameTitle(work.title);
    setRenameError(null);
    setRenameOpen(true);
  };

  const handleRename = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!work || renamePending) {
      return;
    }
    const title = renameTitle.trim();
    if (!title) {
      setRenameError('请输入作品名称');
      return;
    }
    if (Array.from(title).length > WORK_TITLE_MAX_LENGTH) {
      setRenameError(`作品名称最多 ${WORK_TITLE_MAX_LENGTH} 个字符`);
      return;
    }
    setRenameError(null);
    try {
      await updateWork.mutateAsync({ workId: work.id, input: { title } });
      toast({ title: '作品已重命名', variant: 'success' });
      setRenameOpen(false);
    } catch (error) {
      setRenameError(errorMessage(error, '保存失败，请稍后重试'));
    }
  };

  const handleDelete = async (): Promise<void> => {
    if (!work || deleteWork.isPending) {
      return;
    }
    setDeleting(true);
    try {
      await deleteWork.mutateAsync(work.id);
      toast({ title: '作品已删除', description: '仅移除作品记录，素材库中的素材不受影响', variant: 'success' });
      setDeleteOpen(false);
      router.push('/app/works');
    } catch (error) {
      setDeleting(false);
      toast({ title: '删除失败', description: errorMessage(error, '请稍后重试'), variant: 'error' });
    }
  };

  if (workQuery.isPending) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 md:space-y-6" aria-busy="true" aria-label="正在加载作品">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-8 w-64" />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="aspect-square rounded-2xl" />
            <Skeleton className="aspect-square rounded-2xl" />
          </div>
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (workQuery.isError || !work) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Link href="/app/works" className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            作品库
          </Link>
        </div>
        <ErrorState
          title="作品加载失败"
          description={
            workQuery.error instanceof Error
              ? workQuery.error.message
              : '作品不存在或已被删除，请返回作品库查看其他作品。'
          }
          onRetry={() => void workQuery.refetch()}
          retrying={workQuery.isFetching}
        />
        <div className="flex justify-center">
          <Button type="button" variant="outline" asChild>
            <Link href="/app/works">返回作品库</Link>
          </Button>
        </div>
      </div>
    );
  }

  const recreationHref = buildRecreationHref(work.sourceToolKey, work.sourceJobId);

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/app/works" className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          作品库
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-foreground">作品详情</span>
      </div>

      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-all text-xl font-semibold tracking-tight text-foreground md:text-2xl">{work.title}</h1>
            {work.isDemo ? <DemoBadge label="演示作品 · 模拟生成" /> : null}
            {work.isFavorite ? (
              <Badge variant="warning">
                <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                已收藏
              </Badge>
            ) : null}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground md:text-sm">
            来源：{work.sourceToolName ?? '生成作品'} · 创建于 {formatDateTime(work.createdAt)} · 更新于 {formatDateTime(work.updatedAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" loading={favoritePending} onClick={() => void handleToggleFavorite()}>
            {!favoritePending ? (
              <Star className={cn('h-4 w-4', work.isFavorite ? 'fill-current text-warning' : '')} aria-hidden="true" />
            ) : null}
            {work.isFavorite ? '取消收藏' : '收藏'}
          </Button>
          <Button type="button" variant="outline" onClick={openRename}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
            重命名
          </Button>
          <Button
            type="button"
            variant="outline"
            className="text-destructive hover:bg-destructive-soft hover:text-destructive"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            删除
          </Button>
          {recreationHref ? (
            <Button type="button" asChild>
              <Link href={recreationHref}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                再次创作
              </Link>
            </Button>
          ) : (
            <Button type="button" disabled title="该作品没有可用的来源任务，无法再次创作">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              再次创作
            </Button>
          )}
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start">
        <section aria-label="作品内容">
          {work.items.length === 0 ? (
            <EmptyState
              icon={FolderHeart}
              title="作品素材已全部删除"
              description="该作品关联的素材已从素材库删除，无法预览或下载；可以删除本作品，或使用“再次创作”重新生成。"
              className="bg-card py-12"
            />
          ) : (
            <div className={cn('grid gap-3', work.items.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
              {work.items.map((item) => (
                <div key={item.id} className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
                  <button
                    type="button"
                    onClick={() => setPreviewItem(item)}
                    aria-label={`预览作品素材 ${item.sortIndex + 1}${work.isDemo ? ` · ${item.kind === 'VIDEO' ? '演示结果' : '演示生成'} · 模拟生成` : ''}`}
                    className="relative block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    {item.urls.thumbnail ? (
                      <img
                        src={item.urls.thumbnail}
                        alt={`${work.title} 素材 ${item.sortIndex + 1}`}
                        className="aspect-square w-full bg-muted object-cover"
                      />
                    ) : item.kind === 'VIDEO' ? (
                      <div
                        aria-hidden="true"
                        className="flex aspect-square w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-indigo-50 via-violet-50 to-indigo-100 text-primary"
                      >
                        <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-card/80 shadow-sm">
                          <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                        </span>
                        <span className="text-xs font-medium text-primary/80">点击预览视频</span>
                      </div>
                    ) : (
                      <div
                        aria-hidden="true"
                        className="flex aspect-square w-full flex-col items-center justify-center gap-2 bg-muted text-muted-foreground"
                      >
                        <FolderHeart className="h-8 w-8" aria-hidden="true" />
                        <span className="text-xs">点击预览素材</span>
                      </div>
                    )}
                    {item.kind === 'VIDEO' && item.urls.thumbnail ? (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-slate-950/55 text-white shadow-sm">
                          <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                        </span>
                      </span>
                    ) : null}
                    {work.isDemo ? (
                      <span aria-hidden="true" className="absolute left-2 top-2">
                        <DemoBadge label={item.kind === 'VIDEO' ? '演示结果 · 模拟生成' : '演示生成 · 模拟生成'} />
                      </span>
                    ) : null}
                  </button>
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                    <span className="min-w-0 truncate text-xs text-muted-foreground" title={item.name}>
                      {item.width && item.height ? `${item.width} × ${item.height} · ` : ''}
                      {item.name}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button type="button" variant="outline" size="sm" className="h-8 px-2.5 text-xs" onClick={() => setPreviewItem(item)}>
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        预览
                      </Button>
                      <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs" asChild>
                        <a href={item.urls.download} download>
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          下载
                        </a>
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <Card>
          <CardHeader>
            <CardTitle>作品信息</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="space-y-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">来源工具</dt>
                <dd className="text-right font-medium text-foreground">{work.sourceToolName ?? '未知'}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">素材数量</dt>
                <dd className="text-right font-medium text-foreground">{work.itemCount} 个</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">来源任务</dt>
                <dd className="text-right font-medium text-foreground">
                  {work.sourceJobId ? (
                    <Link href={`/app/jobs/${work.sourceJobId}`} className="text-primary hover:underline">
                      任务 {work.sourceJobId.slice(0, 8)}
                    </Link>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">内容标识</dt>
                <dd className="text-right font-medium text-foreground">
                  {work.isDemo ? '演示作品（模拟生成，非真实 AI 生成）' : '—'}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">创建时间</dt>
                <dd className="text-right text-foreground">{formatDateTime(work.createdAt)}</dd>
              </div>
            </dl>
            <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <p>
                “再次创作”会跳转到来源工具页，并预填本作品使用的提示词、比例/强度、风格等参数（原始输入仅对工作空间成员可见）；调整后可直接重新生成。删除作品只移除作品记录，不会删除素材库中的素材。
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 素材预览 */}
      <Dialog
        open={previewItem !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewItem(null);
          }
        }}
      >
        <DialogContent className="max-w-3xl gap-0 overflow-hidden p-0">
          {previewItem ? (
            <>
              <div className="p-5 pb-4 pr-14 md:p-6 md:pb-4 md:pr-14">
                <DialogHeader className="mb-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">素材 {previewItem.sortIndex + 1}</Badge>
                    {work.isDemo ? <DemoBadge label="演示作品 · 模拟生成" /> : null}
                  </div>
                  <DialogTitle className="break-all text-lg">{previewItem.name}</DialogTitle>
                  <DialogDescription>
                    {previewItem.width && previewItem.height ? `${previewItem.width} × ${previewItem.height} · ` : ''}
                    {previewItem.mimeType}
                  </DialogDescription>
                </DialogHeader>
              </div>
              <div className="flex items-center justify-center bg-slate-950/95">
                {previewItem.kind === 'VIDEO' ? (
                  <video
                    key={previewItem.id}
                    src={previewItem.urls.content}
                    poster={previewItem.urls.thumbnail ?? undefined}
                    controls
                    playsInline
                    preload="metadata"
                    aria-label={`视频预览：${previewItem.name}`}
                    className="mx-auto max-h-[55vh] w-full bg-black object-contain"
                  />
                ) : previewItem.kind === 'IMAGE' ? (
                  <img
                    src={previewItem.urls.content}
                    alt={`${work.title} 素材 ${previewItem.sortIndex + 1}`}
                    className="mx-auto max-h-[55vh] w-full object-contain"
                  />
                ) : (
                  <audio
                    key={previewItem.id}
                    src={previewItem.urls.content}
                    controls
                    preload="metadata"
                    aria-label={`音频预览：${previewItem.name}`}
                    className="m-5 w-full max-w-md"
                  />
                )}
              </div>
              <DialogFooter className="m-0 gap-2 border-t border-border bg-background/60 px-5 py-4 md:px-6">
                <Button type="button" variant="ghost" onClick={() => setPreviewItem(null)}>
                  关闭
                </Button>
                <Button variant="outline" asChild>
                  <a href={previewItem.urls.download} download>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    下载
                  </a>
                </Button>
                {recreationHref ? (
                  <Button asChild>
                    <Link href={recreationHref}>
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      再次创作
                    </Link>
                  </Button>
                ) : null}
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* 重命名 */}
      <Dialog
        open={renameOpen}
        onOpenChange={(open) => {
          if (!open && !renamePending) {
            setRenameOpen(false);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>重命名作品</DialogTitle>
            <DialogDescription>作品名称用于在作品库中展示与搜索，最长 {WORK_TITLE_MAX_LENGTH} 个字符。</DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void handleRename(event)} noValidate className="space-y-4">
            <FormError message={renameError} />
            <div className="space-y-2">
              <Label htmlFor="work-rename-title">作品名称</Label>
              <Input
                id="work-rename-title"
                value={renameTitle}
                onChange={(event) => {
                  setRenameTitle(event.target.value);
                  setRenameError(null);
                }}
                maxLength={WORK_TITLE_MAX_LENGTH}
                autoComplete="off"
                aria-invalid={renameError ? true : undefined}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenameOpen(false)} disabled={renamePending}>
                取消
              </Button>
              <Button type="submit" loading={renamePending}>
                保存修改
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 删除确认 */}
      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleteWork.isPending) {
            setDeleteOpen(false);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>删除作品</DialogTitle>
            <DialogDescription>
              确定删除“{work.title}”吗？删除后将从作品库中移除，但不会删除素材库中的素材与来源任务的结果记录。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)} disabled={deleteWork.isPending}>
              取消
            </Button>
            <Button type="button" variant="destructive" loading={deleteWork.isPending} onClick={() => void handleDelete()}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              删除作品
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
