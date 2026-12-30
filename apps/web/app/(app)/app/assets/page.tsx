'use client';

import {
  ASSET_ACCEPT_ATTR,
  ASSET_CATEGORIES,
  ASSET_FORMAT_HINT,
  ASSET_KIND_LABELS,
  ASSET_SORT_OPTIONS,
  MAX_BATCH_ASSETS,
  assetCategoryLabel,
  type AssetCategory,
  type AssetDto,
  type AssetKind,
  type AssetSort,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CheckSquare,
  Download,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  SearchX,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';

import { AssetBatchEditDialog } from '@/components/assets/asset-batch-edit-dialog';
import { AssetCard } from '@/components/assets/asset-card';
import { AssetEditDialog } from '@/components/assets/asset-edit-dialog';
import { AssetKindIcon } from '@/components/assets/asset-kind';
import { AssetPreviewDialog } from '@/components/assets/asset-preview-dialog';
import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import {
  inferAssetKind,
  uploadAssetRequest,
  validateUploadFile,
  type UploadTask,
} from '@/lib/asset-upload';
import { formatBytes, formatDateTime } from '@/lib/format';
import { useDebouncedValue } from '@/lib/hooks';
import {
  queryKeys,
  useAssets,
  useBatchDeleteAssets,
  useDeleteAsset,
  useWorkspaceUsage,
  type AssetFilters,
} from '@/lib/queries';
import { cn } from '@/lib/utils';

const PAGE_LIMIT = 24;

const KIND_TABS: ReadonlyArray<{ value: 'ALL' | AssetKind; label: string }> = [
  { value: 'ALL', label: '全部' },
  { value: 'IMAGE', label: '图片' },
  { value: 'AUDIO', label: '音频' },
  { value: 'VIDEO', label: '视频' },
];

export default function AssetsPage() {
  const { workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);
  const [kind, setKind] = useState<'ALL' | AssetKind>('ALL');
  const [category, setCategory] = useState<'ALL' | AssetCategory>('ALL');
  const [tag, setTag] = useState('ALL');
  const [sort, setSort] = useState<AssetSort>('newest');
  const [view, setView] = useState<'grid' | 'list'>('grid');

  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [previewAsset, setPreviewAsset] = useState<AssetDto | null>(null);
  const [editingAsset, setEditingAsset] = useState<AssetDto | null>(null);
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AssetDto | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filters = useMemo<AssetFilters>(
    () => ({
      ...(kind !== 'ALL' ? { kind } : {}),
      ...(category !== 'ALL' ? { category } : {}),
      ...(tag !== 'ALL' ? { tag } : {}),
      ...(debouncedSearch.trim() ? { q: debouncedSearch.trim() } : {}),
      sort,
      limit: PAGE_LIMIT,
    }),
    [kind, category, tag, debouncedSearch, sort],
  );

  const assetsQuery = useAssets(workspace.id, filters);
  const usageQuery = useWorkspaceUsage(workspace.id);
  const deleteAsset = useDeleteAsset(workspace.id);
  const batchDelete = useBatchDeleteAssets(workspace.id);

  const assets = useMemo(() => assetsQuery.data?.pages.flatMap((page) => page.items) ?? [], [assetsQuery.data]);
  const availableTags = useMemo(() => assetsQuery.data?.pages[0]?.availableTags ?? [], [assetsQuery.data]);
  const selectedList = useMemo(() => [...selectedIds], [selectedIds]);
  const isFilteredView = debouncedSearch.trim() !== '' || kind !== 'ALL' || category !== 'ALL' || tag !== 'ALL';
  const hasActiveFilters = searchInput.trim() !== '' || kind !== 'ALL' || category !== 'ALL' || tag !== 'ALL';
  const allSelected = assets.length > 0 && assets.every((asset) => selectedIds.has(asset.id));

  const exitSelectMode = useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
  }, []);

  // 切换工作空间时重置本页所有交互状态
  useEffect(() => {
    setSearchInput('');
    setKind('ALL');
    setCategory('ALL');
    setTag('ALL');
    setSort('newest');
    setSelectMode(false);
    setSelectedIds(new Set());
    setPreviewAsset(null);
    setEditingAsset(null);
    setBatchEditOpen(false);
    setDeleteTarget(null);
    setBatchDeleteOpen(false);
    setUploads([]);
    setDragActive(false);
  }, [workspace.id]);

  // 列表变化（筛选/删除/上传）后，仅保留仍在当前列表中的选中项
  useEffect(() => {
    setSelectedIds((previous) => {
      if (previous.size === 0) {
        return previous;
      }
      const visible = new Set(assets.map((asset) => asset.id));
      const next = new Set([...previous].filter((id) => visible.has(id)));
      const unchanged = next.size === previous.size && [...next].every((id) => previous.has(id));
      return unchanged ? previous : next;
    });
  }, [assets]);

  // 正在筛选的标签被全部删除后，自动回到“全部标签”
  useEffect(() => {
    if (tag !== 'ALL' && assetsQuery.isSuccess && !availableTags.includes(tag)) {
      setTag('ALL');
    }
  }, [tag, availableTags, assetsQuery.isSuccess]);

  const resetFilters = (): void => {
    setSearchInput('');
    setKind('ALL');
    setCategory('ALL');
    setTag('ALL');
    setSort('newest');
    exitSelectMode();
  };

  const toggleSelectMode = (): void => {
    if (selectMode) {
      exitSelectMode();
      return;
    }
    setSelectMode(true);
    setSelectedIds(new Set());
  };

  const toggleSelect = useCallback((asset: AssetDto) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(asset.id)) {
        next.delete(asset.id);
      } else {
        next.add(asset.id);
      }
      return next;
    });
  }, []);

  const toggleSelectAll = (): void => {
    if (allSelected) {
      setSelectedIds(new Set());
      return;
    }
    const visibleIds = assets.map((asset) => asset.id);
    const limited = visibleIds.slice(0, MAX_BATCH_ASSETS);
    setSelectedIds(new Set(limited));
    if (visibleIds.length > MAX_BATCH_ASSETS) {
      toast({
        title: `单次最多批量操作 ${MAX_BATCH_ASSETS} 个素材`,
        description: `已选择当前列表前 ${MAX_BATCH_ASSETS} 个。`,
      });
    }
  };

  // ---------- 上传 ----------
  const patchTask = useCallback((id: string, patch: Partial<UploadTask>) => {
    setUploads((previous) => previous.map((task) => (task.id === id ? { ...task, ...patch } : task)));
  }, []);

  const runSingleUpload = useCallback(
    async (task: UploadTask, workspaceId: string): Promise<boolean> => {
      const validationError = validateUploadFile(task.file);
      if (validationError) {
        patchTask(task.id, { status: 'error', error: validationError });
        return false;
      }
      patchTask(task.id, { status: 'uploading', progress: 0, error: undefined });
      try {
        await uploadAssetRequest(workspaceId, task.file, (percent) => patchTask(task.id, { progress: percent }));
        patchTask(task.id, { status: 'done', progress: 100, error: undefined });
        return true;
      } catch (error) {
        patchTask(task.id, { status: 'error', error: errorMessage(error, '上传失败，请重试') });
        return false;
      }
    },
    [patchTask],
  );

  const announceUploadResult = useCallback(
    (success: number, failed: number): void => {
      if (success > 0) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.assets(workspace.id) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.usage(workspace.id) });
      }
      if (success > 0 && failed === 0) {
        toast({ title: `已上传 ${success} 个素材`, variant: 'success' });
      } else if (success > 0) {
        toast({
          title: `上传完成：成功 ${success} 个，失败 ${failed} 个`,
          description: '可在上传队列查看失败原因并重试。',
          variant: 'error',
        });
      } else if (failed > 0) {
        toast({ title: '上传失败', description: '请查看上传队列中的错误原因后重试。', variant: 'error' });
      }
    },
    [queryClient, toast, workspace.id],
  );

  const startUploads = useCallback(
    async (files: File[]): Promise<void> => {
      if (files.length === 0 || isUploading) {
        return;
      }
      const workspaceId = workspace.id;
      const tasks: UploadTask[] = files.map((file) => ({
        id: crypto.randomUUID(),
        file,
        name: file.name || '未命名素材',
        sizeBytes: file.size,
        kind: inferAssetKind(file),
        progress: 0,
        status: 'queued',
      }));
      setUploads((previous) => [...tasks, ...previous].slice(0, 30));
      setIsUploading(true);
      let success = 0;
      let failed = 0;
      try {
        for (const task of tasks) {
          const ok = await runSingleUpload(task, workspaceId);
          if (ok) {
            success += 1;
          } else {
            failed += 1;
          }
        }
      } finally {
        setIsUploading(false);
      }
      announceUploadResult(success, failed);
    },
    [announceUploadResult, isUploading, runSingleUpload, workspace.id],
  );

  const retryUpload = async (taskId: string): Promise<void> => {
    if (isUploading) {
      return;
    }
    const task = uploads.find((item) => item.id === taskId);
    if (!task) {
      return;
    }
    setIsUploading(true);
    let ok = false;
    try {
      ok = await runSingleUpload(task, workspace.id);
    } finally {
      setIsUploading(false);
    }
    announceUploadResult(ok ? 1 : 0, ok ? 0 : 1);
  };

  const handleFiles = (fileList: FileList | File[] | null): void => {
    if (!fileList) {
      return;
    }
    const files = Array.from(fileList);
    if (files.length > 0) {
      void startUploads(files);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragActive(false);
    if (isUploading) {
      return;
    }
    handleFiles(event.dataTransfer.files);
  };

  // ---------- 删除 ----------
  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget) {
      return;
    }
    try {
      await deleteAsset.mutateAsync(deleteTarget.id);
      toast({ title: '素材已删除', variant: 'success' });
      setDeleteTarget(null);
    } catch (error) {
      toast({ title: '删除失败', description: errorMessage(error), variant: 'error' });
    }
  };

  const confirmBatchDelete = async (): Promise<void> => {
    if (selectedIds.size === 0) {
      return;
    }
    try {
      const result = await batchDelete.mutateAsync({ ids: selectedList });
      toast({ title: `已删除 ${result.deletedIds.length} 个素材`, variant: 'success' });
      setBatchDeleteOpen(false);
      exitSelectMode();
    } catch (error) {
      toast({ title: '批量删除失败', description: errorMessage(error), variant: 'error' });
    }
  };

  return (
    <div className="space-y-4 md:space-y-6">
      {/* 页头与用量 */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">素材库</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            上传与管理图片、音频、视频素材，支持分类、标签、预览与下载。
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            {usageQuery.data ? (
              <>
                <span>共 {usageQuery.data.assetCount} 个素材</span>
                <span aria-hidden="true">·</span>
                <span>
                  已用 {formatBytes(usageQuery.data.storageUsedBytes)} / {formatBytes(usageQuery.data.storageQuotaBytes)}
                </span>
                <Progress
                  value={usageQuery.data.storageUsedBytes}
                  max={usageQuery.data.storageQuotaBytes}
                  className="h-1.5 w-24"
                  label="存储空间使用量"
                />
              </>
            ) : usageQuery.isError ? (
              <span>用量信息加载失败，可稍后刷新页面</span>
            ) : (
              <Skeleton className="h-4 w-48" />
            )}
          </div>
        </div>
      </header>

      {/* 上传区（点击选择 / 拖拽） */}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!isUploading) {
            setDragActive(true);
          }
        }}
        onDragLeave={(event) => {
          if (event.relatedTarget && event.currentTarget.contains(event.relatedTarget as Node)) {
            return;
          }
          setDragActive(false);
        }}
        onDrop={handleDrop}
        className={cn(
          'rounded-2xl border-2 border-dashed bg-card p-4 shadow-soft transition-colors md:p-5',
          dragActive ? 'border-primary bg-primary/[0.04]' : 'border-border',
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ASSET_ACCEPT_ATTR}
          className="sr-only"
          aria-label="选择要上传的素材文件"
          disabled={isUploading}
          onChange={(event) => {
            handleFiles(event.target.files);
            event.target.value = '';
          }}
        />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground md:text-base">
                {isUploading ? '正在上传素材…' : dragActive ? '松开鼠标即可上传' : '上传素材'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground md:text-sm">
                {ASSET_FORMAT_HINT}。一次可选择多个文件，系统按顺序逐个上传并展示进度；也可直接拖拽到此处。
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="lg"
            className="w-full shrink-0 sm:w-auto"
            loading={isUploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {!isUploading ? <UploadCloud className="h-4 w-4" aria-hidden="true" /> : null}
            选择文件上传
          </Button>
        </div>
      </div>

      {/* 上传队列 */}
      {uploads.length > 0 ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium text-foreground">上传队列</p>
              <Badge variant="outline">
                {uploads.filter((task) => task.status === 'done').length}/{uploads.length} 已完成
              </Badge>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isUploading || !uploads.some((task) => task.status === 'done')}
              onClick={() => setUploads((previous) => previous.filter((task) => task.status !== 'done'))}
            >
              清除已完成
            </Button>
          </div>
          <ul className="divide-y divide-border">
            {uploads.map((task) => (
              <li key={task.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    className={cn(
                      'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                      task.status === 'error' && 'bg-destructive-soft text-destructive',
                      task.status === 'done' && 'bg-success-soft text-success',
                      (task.status === 'uploading' || task.status === 'queued') && 'bg-primary/10 text-primary',
                    )}
                  >
                    {task.status === 'uploading' || task.status === 'queued' ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : task.status === 'done' ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <AlertCircle className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium text-foreground" title={task.name}>
                        {task.name}
                      </p>
                      <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(task.sizeBytes)}</span>
                    </div>
                    {task.status === 'uploading' ? (
                      <div className="mt-1.5 flex items-center gap-2">
                        <Progress value={task.progress} className="h-1.5 flex-1" label={`${task.name} 上传进度`} />
                        <span className="w-9 text-right text-[11px] tabular-nums text-muted-foreground">{task.progress}%</span>
                      </div>
                    ) : task.status === 'error' ? (
                      <p className="mt-0.5 break-words text-xs text-destructive">{task.error ?? '上传失败，请重试'}</p>
                    ) : (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {task.status === 'queued' ? '等待上传' : '上传完成，已加入素材库'}
                      </p>
                    )}
                  </div>
                </div>
                {task.status === 'error' ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-end sm:self-auto"
                    disabled={isUploading}
                    onClick={() => void retryUpload(task.id)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    重试
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {/* 搜索与筛选工具栏 */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="relative w-full xl:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="搜索素材名称"
              aria-label="搜索素材名称"
              className="pl-9 pr-10"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="清空搜索"
                className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg bg-muted p-1" role="group" aria-label="按类型筛选">
              {KIND_TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={kind === tab.value}
                  onClick={() => setKind(tab.value)}
                  className={cn(
                    'h-9 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    kind === tab.value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <Select
              aria-label="按分类筛选"
              value={category}
              onChange={(event) => setCategory(event.target.value as 'ALL' | AssetCategory)}
              wrapperClassName="w-[calc(50%-0.25rem)] sm:w-36"
            >
              <option value="ALL">全部分类</option>
              {ASSET_CATEGORIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
            <Select
              aria-label="按标签筛选"
              value={availableTags.includes(tag) || tag === 'ALL' ? tag : 'ALL'}
              onChange={(event) => setTag(event.target.value)}
              wrapperClassName="w-[calc(50%-0.25rem)] sm:w-36"
            >
              <option value="ALL">全部标签</option>
              {availableTags.map((item) => (
                <option key={item} value={item}>
                  #{item}
                </option>
              ))}
            </Select>
            <Select
              aria-label="排序方式"
              value={sort}
              onChange={(event) => setSort(event.target.value as AssetSort)}
              wrapperClassName="w-[calc(50%-0.25rem)] sm:w-32"
            >
              {ASSET_SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1">
              <button
                type="button"
                aria-label="网格视图"
                aria-pressed={view === 'grid'}
                onClick={() => setView('grid')}
                className={cn(
                  'inline-flex h-9 w-9 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  view === 'grid' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <LayoutGrid className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="列表视图"
                aria-pressed={view === 'list'}
                onClick={() => setView('list')}
                className={cn(
                  'inline-flex h-9 w-9 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  view === 'list' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <List className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <Button
              type="button"
              variant={selectMode ? 'default' : 'outline'}
              className="h-11 md:h-10"
              onClick={toggleSelectMode}
              aria-pressed={selectMode}
            >
              <CheckSquare className="h-4 w-4" aria-hidden="true" />
              {selectMode ? '退出选择' : '批量选择'}
            </Button>
          </div>
        </div>

        {hasActiveFilters || sort !== 'newest' || assetsQuery.isSuccess ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span aria-live="polite">
              {assetsQuery.isPending
                ? '正在加载素材…'
                : assetsQuery.isError
                  ? '素材加载失败'
                  : `共找到 ${assets.length}${assetsQuery.hasNextPage ? '+' : ''} 个素材`}
            </span>
            {hasActiveFilters || sort !== 'newest' ? (
              <button
                type="button"
                onClick={resetFilters}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                重置筛选
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 批量操作栏 */}
      {selectMode ? (
        <div
          className="sticky top-16 z-20 flex flex-col gap-3 rounded-2xl border border-primary/25 bg-card p-3 shadow-pop sm:flex-row sm:items-center sm:justify-between"
          role="region"
          aria-label="批量操作"
        >
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-foreground" aria-live="polite">
              已选 {selectedIds.size} 个
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={toggleSelectAll} disabled={assets.length === 0}>
              <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
              {allSelected ? '取消全选' : '全选当前列表'}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={selectedIds.size === 0}
              onClick={() => setBatchEditOpen(true)}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              批量编辑
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={selectedIds.size === 0}
              onClick={() => setBatchDeleteOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              批量删除
            </Button>
          </div>
        </div>
      ) : null}

      {/* 素材列表：loading / error / empty / success */}
      {assetsQuery.isPending ? (
        view === 'grid' ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5" aria-busy="true" aria-label="正在加载素材">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} className="overflow-hidden rounded-2xl border border-border bg-card">
                <Skeleton className="aspect-[4/3] rounded-none" />
                <div className="space-y-2 p-3">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2" aria-busy="true" aria-label="正在加载素材">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-20 w-full rounded-2xl" />
            ))}
          </div>
        )
      ) : assetsQuery.isError ? (
        <ErrorState
          title="素材列表加载失败"
          description={assetsQuery.error instanceof Error ? assetsQuery.error.message : '请稍后重试。'}
          onRetry={() => void assetsQuery.refetch()}
          retrying={assetsQuery.isFetching}
        />
      ) : assets.length === 0 ? (
        isFilteredView ? (
          <EmptyState
            icon={SearchX}
            title="没有符合条件的素材"
            description={
              searchInput.trim()
                ? `没有找到与“${searchInput.trim()}”匹配的素材，试试其他关键词或调整筛选条件。`
                : '当前筛选条件下没有素材，试试调整类型、分类或标签。'
            }
            action={
              <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                重置筛选
              </Button>
            }
            className="bg-card py-12"
          />
        ) : (
          <EmptyState
            icon={ImageIcon}
            title="素材库还是空的"
            description="上传第一张图片、一段音频或视频，开始管理你的营销素材。支持拖拽上传，系统会自动校验文件类型、大小与空间用量。"
            action={
              <Button type="button" onClick={() => fileInputRef.current?.click()} disabled={isUploading}>
                <UploadCloud className="h-4 w-4" aria-hidden="true" />
                上传第一个素材
              </Button>
            }
            className="bg-card py-12"
          />
        )
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {assets.map((asset) => (
            <AssetCard
              key={asset.id}
              asset={asset}
              selectMode={selectMode}
              selected={selectedIds.has(asset.id)}
              onToggleSelect={toggleSelect}
              onOpen={setPreviewAsset}
            />
          ))}
        </div>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border">
            {assets.map((asset) => (
              <AssetListRow
                key={asset.id}
                asset={asset}
                selectMode={selectMode}
                selected={selectedIds.has(asset.id)}
                onToggleSelect={toggleSelect}
                onOpen={setPreviewAsset}
                onEdit={setEditingAsset}
                onDelete={setDeleteTarget}
              />
            ))}
          </ul>
        </Card>
      )}

      {assetsQuery.isSuccess && assets.length > 0 && assetsQuery.hasNextPage ? (
        <div className="flex justify-center pt-1">
          <Button
            type="button"
            variant="outline"
            loading={assetsQuery.isFetchingNextPage}
            onClick={() => void assetsQuery.fetchNextPage()}
          >
            加载更多素材
          </Button>
        </div>
      ) : null}

      {/* 预览 / 编辑 / 批量编辑与删除确认 */}
      <AssetPreviewDialog
        asset={previewAsset}
        onClose={() => setPreviewAsset(null)}
        onEdit={(asset) => {
          setPreviewAsset(null);
          setEditingAsset(asset);
        }}
        onDelete={(asset) => {
          setPreviewAsset(null);
          setDeleteTarget(asset);
        }}
      />
      <AssetEditDialog asset={editingAsset} workspaceId={workspace.id} onClose={() => setEditingAsset(null)} />
      <AssetBatchEditDialog
        open={batchEditOpen}
        onOpenChange={setBatchEditOpen}
        workspaceId={workspace.id}
        selectedIds={selectedList}
        availableTags={availableTags}
        onDone={exitSelectMode}
      />

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteAsset.isPending) {
            setDeleteTarget(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>删除素材</DialogTitle>
            <DialogDescription>
              确定删除“{deleteTarget?.name}”吗？删除后将从素材库和存储中移除，且无法恢复。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleteAsset.isPending}>
              取消
            </Button>
            <Button type="button" variant="destructive" loading={deleteAsset.isPending} onClick={() => void confirmDelete()}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              删除素材
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={batchDeleteOpen}
        onOpenChange={(open) => {
          if (!open && !batchDelete.isPending) {
            setBatchDeleteOpen(false);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>批量删除 {selectedIds.size} 个素材</DialogTitle>
            <DialogDescription>
              删除后这些素材将从素材库与存储中移除，且无法恢复。此操作不会影响额度与其他素材。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBatchDeleteOpen(false)} disabled={batchDelete.isPending}>
              取消
            </Button>
            <Button type="button" variant="destructive" loading={batchDelete.isPending} onClick={() => void confirmBatchDelete()}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              确认删除 {selectedIds.size} 个
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AssetListRow({
  asset,
  selectMode,
  selected,
  onToggleSelect,
  onOpen,
  onEdit,
  onDelete,
}: {
  asset: AssetDto;
  selectMode: boolean;
  selected: boolean;
  onToggleSelect: (asset: AssetDto) => void;
  onOpen: (asset: AssetDto) => void;
  onEdit: (asset: AssetDto) => void;
  onDelete: (asset: AssetDto) => void;
}) {
  return (
    <li className={cn('flex items-center gap-2 px-3 py-3 transition-colors sm:gap-3 sm:px-4', selected ? 'bg-primary/[0.04]' : 'hover:bg-muted/40')}>
      {selectMode ? (
        <button
          type="button"
          onClick={() => onToggleSelect(asset)}
          aria-label={selected ? `取消选择 ${asset.name}` : `选择 ${asset.name}`}
          aria-pressed={selected}
          className={cn(
            'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            selected ? 'border-primary bg-primary text-white' : 'border-border bg-card text-transparent hover:border-primary/50',
          )}
        >
          <Check className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}

      <button
        type="button"
        onClick={() => (selectMode ? onToggleSelect(asset) : onOpen(asset))}
        tabIndex={selectMode ? -1 : undefined}
        aria-hidden={selectMode ? true : undefined}
        aria-label={selectMode ? undefined : `预览 ${asset.name}`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="relative inline-flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted">
          {asset.kind === 'IMAGE' && asset.urls.thumbnail ? (
            <img src={asset.urls.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <AssetKindIcon
              kind={asset.kind}
              className={cn('h-5 w-5', asset.kind === 'VIDEO' ? 'text-primary' : 'text-warning')}
            />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="max-w-full truncate text-sm font-medium text-foreground" title={asset.name}>
              {asset.name}
            </span>
            <Badge variant="secondary">{ASSET_KIND_LABELS[asset.kind]}</Badge>
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
            <span>{formatBytes(asset.sizeBytes)}</span>
            {asset.width && asset.height ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {asset.width}×{asset.height}
                </span>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <span>{assetCategoryLabel(asset.category)}</span>
            <span aria-hidden="true" className="hidden sm:inline">
              ·
            </span>
            <span className="hidden sm:inline">{formatDateTime(asset.createdAt)}</span>
          </span>
          {asset.tags.length > 0 ? (
            <span className="mt-1 flex flex-wrap gap-1">
              {asset.tags.slice(0, 4).map((tag) => (
                <span key={tag} className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  #{tag}
                </span>
              ))}
              {asset.tags.length > 4 ? <span className="text-[10px] text-muted-foreground">+{asset.tags.length - 4}</span> : null}
            </span>
          ) : null}
        </span>
      </button>

      {!selectMode ? (
        <div className="flex shrink-0 items-center gap-0.5">
          <RowIconButton label={`编辑 ${asset.name}`} onClick={() => onEdit(asset)}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </RowIconButton>
          <a
            href={asset.urls.download}
            download
            aria-label={`下载 ${asset.name}`}
            title="下载"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
          </a>
          <RowIconButton label={`删除 ${asset.name}`} onClick={() => onDelete(asset)} danger>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </RowIconButton>
        </div>
      ) : null}
    </li>
  );
}

function RowIconButton({
  label,
  onClick,
  danger = false,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        danger ? 'hover:bg-destructive-soft hover:text-destructive' : 'hover:bg-muted hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}
