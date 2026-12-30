'use client';

import {
  ASSET_KINDS,
  ASSET_KIND_LABELS,
  TOOL_CATALOG,
  type AssetKind,
  type WorkDto,
} from '@mfaa/contracts';
import { FolderHeart, Loader2, Search, SearchX, Sparkles, Star, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useDebouncedValue } from '@/lib/hooks';
import { useUpdateWork, useWorks, type WorkFilters } from '@/lib/queries';
import { cn } from '@/lib/utils';

const AVAILABLE_TOOLS = TOOL_CATALOG.filter((tool) => tool.availability === 'available');
const PAGE_LIMIT = 12;

/**
 * 作品库：
 * - 按标题关键词、来源工具、类型、是否收藏筛选；游标分页（加载更多）
 * - 收藏/取消收藏即时生效；卡片进入作品详情（预览、下载、重命名、删除、再次创作）
 */
export default function WorksPage() {
  const { workspace } = useWorkspace();
  const { toast } = useToast();
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);
  const [toolFilter, setToolFilter] = useState('ALL');
  const [kindFilter, setKindFilter] = useState<'ALL' | AssetKind>('ALL');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [favoritePendingId, setFavoritePendingId] = useState<string | null>(null);

  const filters = useMemo<WorkFilters>(
    () => ({
      ...(kindFilter !== 'ALL' ? { kind: kindFilter } : {}),
      ...(favoriteOnly ? { favorite: true } : {}),
      ...(toolFilter !== 'ALL' ? { toolKey: toolFilter } : {}),
      ...(debouncedSearch.trim() ? { q: debouncedSearch.trim() } : {}),
      limit: PAGE_LIMIT,
    }),
    [debouncedSearch, favoriteOnly, kindFilter, toolFilter],
  );
  const worksQuery = useWorks(workspace.id, filters);
  const updateWork = useUpdateWork(workspace.id);

  useEffect(() => {
    setSearchInput('');
    setToolFilter('ALL');
    setKindFilter('ALL');
    setFavoriteOnly(false);
  }, [workspace.id]);

  const works = useMemo(() => worksQuery.data?.pages.flatMap((page) => page.items) ?? [], [worksQuery.data]);
  const hasActiveFilters = searchInput.trim() !== '' || toolFilter !== 'ALL' || kindFilter !== 'ALL' || favoriteOnly;

  const resetFilters = (): void => {
    setSearchInput('');
    setToolFilter('ALL');
    setKindFilter('ALL');
    setFavoriteOnly(false);
  };

  const handleToggleFavorite = async (work: WorkDto): Promise<void> => {
    setFavoritePendingId(work.id);
    try {
      await updateWork.mutateAsync({ workId: work.id, input: { isFavorite: !work.isFavorite } });
      toast({ title: work.isFavorite ? '已取消收藏' : '已收藏', variant: 'success' });
    } catch (error) {
      toast({ title: '操作失败', description: errorMessage(error, '请稍后重试'), variant: 'error' });
    } finally {
      setFavoritePendingId(null);
    }
  };

  return (
    <div className="space-y-4 md:space-y-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">作品库</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          集中查看保存后的作品，支持搜索、筛选、收藏、重命名、删除与再次创作。删除作品只移除作品记录，不会删除素材库中的素材。
        </p>
      </header>

      {/* 搜索与筛选 */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="搜索作品名称"
              aria-label="搜索作品名称"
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
            <Select
              aria-label="按来源工具筛选"
              value={toolFilter}
              onChange={(event) => setToolFilter(event.target.value)}
              wrapperClassName="w-[calc(50%-0.25rem)] sm:w-40"
            >
              <option value="ALL">全部来源</option>
              {AVAILABLE_TOOLS.map((tool) => (
                <option key={tool.key} value={tool.key}>
                  {tool.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label="按类型筛选"
              value={kindFilter}
              onChange={(event) => setKindFilter(event.target.value as 'ALL' | AssetKind)}
              wrapperClassName="w-[calc(50%-0.25rem)] sm:w-32"
            >
              <option value="ALL">全部类型</option>
              {ASSET_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {ASSET_KIND_LABELS[kind]}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              variant={favoriteOnly ? 'default' : 'outline'}
              aria-pressed={favoriteOnly}
              onClick={() => setFavoriteOnly((current) => !current)}
              className="h-11 md:h-10"
            >
              <Star className={cn('h-4 w-4', favoriteOnly ? 'fill-current' : '')} aria-hidden="true" />
              仅看收藏
            </Button>
            {hasActiveFilters ? (
              <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                重置筛选
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground" aria-live="polite">
          <span>
            {worksQuery.isPending
              ? '正在加载作品…'
              : worksQuery.isError
                ? '作品加载失败'
                : `共找到 ${works.length}${worksQuery.hasNextPage ? '+' : ''} 个作品`}
          </span>
        </div>
      </div>

      {worksQuery.isPending ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true" aria-label="正在加载作品">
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
      ) : worksQuery.isError ? (
        <ErrorState
          title="作品列表加载失败"
          description={worksQuery.error instanceof Error ? worksQuery.error.message : '请稍后重试。'}
          onRetry={() => void worksQuery.refetch()}
          retrying={worksQuery.isFetching}
        />
      ) : works.length === 0 ? (
        hasActiveFilters ? (
          <EmptyState
            icon={SearchX}
            title="没有符合条件的作品"
            description="试试其他关键词或调整来源工具、类型、收藏筛选条件。"
            action={
              <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                重置筛选
              </Button>
            }
            className="bg-card py-12"
          />
        ) : (
          <EmptyState
            icon={FolderHeart}
            title="还没有作品"
            description="在任一已开放工具（文生图 / 图生图 / 数字人 / 文生视频 / 图生视频 / 高清修复 / 视频反推提示词）的结果面板点击“存作品”后，作品会出现在这里，可收藏、重命名、删除或再次创作。"
            action={
              <Button asChild>
                <Link href="/app/text-to-image">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  去文生图创作
                </Link>
              </Button>
            }
            className="bg-card py-12"
          />
        )
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {works.map((work) => {
            const favoritePending = favoritePendingId === work.id;
            return (
              <div
                key={work.id}
                className="group relative overflow-hidden rounded-2xl border border-border bg-card shadow-soft transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-card"
              >
                <button
                  type="button"
                  onClick={() => void handleToggleFavorite(work)}
                  disabled={favoritePending}
                  aria-label={work.isFavorite ? `取消收藏 ${work.title}` : `收藏 ${work.title}`}
                  aria-pressed={work.isFavorite}
                  className={cn(
                    'absolute right-2 top-2 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70',
                    work.isFavorite
                      ? 'border-warning/30 bg-warning-soft text-warning'
                      : 'border-border bg-card/90 text-muted-foreground hover:text-warning',
                  )}
                >
                  {favoritePending ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Star className={cn('h-4 w-4', work.isFavorite ? 'fill-current' : '')} aria-hidden="true" />
                  )}
                </button>

                <Link
                  href={`/app/works/${work.id}`}
                  className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <div className="relative aspect-[4/3] overflow-hidden bg-muted/60">
                    {work.cover ? (
                      <img
                        src={work.cover.thumbnailUrl ?? work.cover.url}
                        alt={`${work.title} 封面`}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-muted text-muted-foreground">
                        <FolderHeart className="h-8 w-8" aria-hidden="true" />
                        <span className="text-xs">暂无可用素材</span>
                      </div>
                    )}
                    {work.isDemo ? (
                      <span className="absolute left-2 top-2">
                        <DemoBadge label="演示生成" />
                      </span>
                    ) : null}
                    <Badge variant="secondary" className="absolute bottom-2 right-2 bg-card/90 backdrop-blur-sm">
                      {work.itemCount} 个素材
                    </Badge>
                  </div>
                  <div className="space-y-1 p-3">
                    <p className="truncate text-sm font-medium text-foreground" title={work.title}>
                      {work.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {work.sourceToolName ?? '生成作品'} · {formatDateTime(work.createdAt)}
                    </p>
                  </div>
                </Link>
              </div>
            );
          })}
        </div>
      )}

      {worksQuery.isSuccess && works.length > 0 && worksQuery.hasNextPage ? (
        <div className="flex justify-center pt-1">
          <Button
            type="button"
            variant="outline"
            loading={worksQuery.isFetchingNextPage}
            onClick={() => void worksQuery.fetchNextPage()}
          >
            加载更多作品
          </Button>
        </div>
      ) : null}
    </div>
  );
}
