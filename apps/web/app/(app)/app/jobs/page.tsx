'use client';

import {
  JOB_FILTER_LABELS,
  JOB_FILTER_VALUES,
  TOOL_CATALOG,
  jobStatusLabel,
  type JobDto,
  type JobFilter,
} from '@mfaa/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ListChecks,
  RefreshCw,
  RotateCcw,
  SearchX,
  Sparkles,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';

import { ToolIcon } from '@/components/layout/tool-icon';
import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { FilterTabs, FilterTabsList, FilterTabsTrigger } from '@/components/ui/filter-tabs';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import { formatCredits, formatDateTime } from '@/lib/format';
import {
  JOB_STATUS_BADGE_VARIANT,
  countActiveJobs,
  describeJobInputSummary,
  isActiveJobStatus,
  toolIconName,
} from '@/lib/jobs';
import { useCancelJob, useRetryJob, useWorkspaceJobs } from '@/lib/queries';
import { cn } from '@/lib/utils';

const AVAILABLE_TOOLS = TOOL_CATALOG.filter((tool) => tool.availability === 'available');
const PAGE_LIMIT = 10;

/**
 * 任务中心：
 * - 状态 Tabs（全部 / 进行中 / 已完成 / 失败 / 已取消）、来源工具筛选、游标分页
 * - 列表存在 queued/running 任务时每 1.5 秒轮询，全部进入终态后自动停止（见 useWorkspaceJobs）
 * - 进行中可取消（额度退回）；失败/已取消可重试（创建新任务并重新扣费）；均可查看详情
 */
export default function JobsPage() {
  const { workspace } = useWorkspace();
  const router = useRouter();
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState<JobFilter>('all');
  const [toolFilter, setToolFilter] = useState<string>('ALL');

  const filters = useMemo(
    () => ({
      status: statusFilter,
      limit: PAGE_LIMIT,
      ...(toolFilter !== 'ALL' ? { toolKey: toolFilter } : {}),
    }),
    [statusFilter, toolFilter],
  );
  const jobsQuery = useWorkspaceJobs(workspace.id, filters);
  const cancelJob = useCancelJob(workspace.id);
  const retryJob = useRetryJob(workspace.id);

  useEffect(() => {
    setStatusFilter('all');
    setToolFilter('ALL');
  }, [workspace.id]);

  const jobs = useMemo(() => jobsQuery.data?.pages.flatMap((page) => page.items) ?? [], [jobsQuery.data]);
  const activeCount = countActiveJobs(jobs);
  const hasFilter = statusFilter !== 'all' || toolFilter !== 'ALL';

  const resetFilters = (): void => {
    setStatusFilter('all');
    setToolFilter('ALL');
  };

  const handleCancel = async (job: JobDto): Promise<void> => {
    try {
      await cancelJob.mutateAsync(job.id);
      toast({ title: '任务已取消', description: `已退回 ${formatCredits(job.costCredits)} 点额度`, variant: 'success' });
    } catch (error) {
      toast({ title: '取消失败', description: errorMessage(error, '请刷新后重试'), variant: 'error' });
    }
  };

  const handleRetry = async (job: JobDto): Promise<void> => {
    try {
      const next = await retryJob.mutateAsync(job.id);
      toast({ title: '已创建重试任务', description: `新任务已排队，重新扣费 ${formatCredits(next.costCredits)} 点`, variant: 'success' });
      router.push(`/app/jobs/${next.id}`);
    } catch (error) {
      toast({ title: '重试失败', description: errorMessage(error, '请稍后重试'), variant: 'error' });
    }
  };

  return (
    <div className="space-y-4 md:space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">任务中心</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            统一查看所有生成任务的排队、进度、结果与额度变化，可取消进行中任务或重试失败任务。
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start sm:self-auto"
          loading={jobsQuery.isFetching && !jobsQuery.isFetchingNextPage}
          onClick={() => void jobsQuery.refetch()}
        >
          {!jobsQuery.isFetching ? <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> : null}
          刷新列表
        </Button>
      </header>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <FilterTabs
          value={statusFilter}
          onValueChange={(value) => setStatusFilter(value as JobFilter)}
          label="按任务状态筛选"
        >
          <FilterTabsList className="grid h-auto w-full grid-cols-5 lg:w-auto">
            {JOB_FILTER_VALUES.map((value) => (
              <FilterTabsTrigger key={value} value={value} className="px-2 py-2 text-xs sm:px-3 sm:text-sm">
                {JOB_FILTER_LABELS[value]}
              </FilterTabsTrigger>
            ))}
          </FilterTabsList>
        </FilterTabs>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="按来源工具筛选"
            value={toolFilter}
            onChange={(event) => setToolFilter(event.target.value)}
            wrapperClassName="w-44"
          >
            <option value="ALL">全部工具</option>
            {AVAILABLE_TOOLS.map((tool) => (
              <option key={tool.key} value={tool.key}>
                {tool.name}
              </option>
            ))}
          </Select>
          {hasFilter ? (
            <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
              重置筛选
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground" aria-live="polite">
        {jobsQuery.isPending ? (
          <span>正在加载任务…</span>
        ) : jobsQuery.isError ? (
          <span>任务列表加载失败</span>
        ) : (
          <span>
            共 {jobs.length}
            {jobsQuery.hasNextPage ? '+' : ''} 个任务
            {activeCount > 0
              ? ` · ${activeCount} 个进行中，每 1.5 秒自动刷新，进入终态后停止轮询`
              : jobs.length > 0
                ? ' · 全部任务已进入终态，轮询已停止'
                : ''}
          </span>
        )}
      </div>

      {jobsQuery.isPending ? (
        <div className="space-y-3" aria-busy="true" aria-label="正在加载任务">
          {Array.from({ length: 3 }).map((_, index) => (
            <Card key={index} className="p-4">
              <div className="flex items-start gap-3">
                <Skeleton className="h-11 w-11 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-72 max-w-full" />
                  <Skeleton className="h-2 w-full max-w-xs" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : jobsQuery.isError ? (
        <ErrorState
          title="任务列表加载失败"
          description={jobsQuery.error instanceof Error ? jobsQuery.error.message : '请稍后重试。'}
          onRetry={() => void jobsQuery.refetch()}
          retrying={jobsQuery.isFetching}
        />
      ) : jobs.length === 0 ? (
        hasFilter ? (
          <EmptyState
            icon={SearchX}
            title="没有符合条件的任务"
            description="当前状态或工具筛选下没有任务，试试切换其他筛选条件。"
            action={
              <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                重置筛选
              </Button>
            }
            className="bg-card py-12"
          />
        ) : (
          <EmptyState
            icon={ListChecks}
            title="还没有生成任务"
            description="前往任一已开放工具（文生图 / 图生图 / 数字人 / 文生视频 / 图生视频 / 高清修复 / 视频反推提示词）提交一个任务，提交后即可在这里查看进度、取消、重试与查看结果。"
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
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border">
            {jobs.map((job) => {
              const active = isActiveJobStatus(job.status);
              const cancelling = cancelJob.isPending && cancelJob.variables === job.id;
              const retrying = retryJob.isPending && retryJob.variables === job.id;
              const summary = describeJobInputSummary(job);
              return (
                <li key={job.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-start md:justify-between md:gap-4">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      className={cn(
                        'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                        job.status === 'failed'
                          ? 'bg-destructive-soft text-destructive'
                          : job.status === 'succeeded'
                            ? 'bg-success-soft text-success'
                            : 'bg-primary/10 text-primary',
                      )}
                    >
                      <ToolIcon name={toolIconName(job.toolKey)} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/app/jobs/${job.id}`}
                          className="text-sm font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {job.toolName}
                        </Link>
                        <Badge variant={JOB_STATUS_BADGE_VARIANT[job.status]}>{jobStatusLabel(job.status)}</Badge>
                        {job.isDemo ? <DemoBadge label="演示任务 · 模拟生成" /> : null}
                        {job.retryOfJobId ? (
                          <span className="text-[11px] text-muted-foreground">由任务 {job.retryOfJobId.slice(0, 8)} 重新发起</span>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        提交于 {formatDateTime(job.createdAt)} · 消耗 {formatCredits(job.costCredits)} 点
                        {job.refunded ? '（已退回）' : ''}
                        {summary ? ` · ${summary}` : ''}
                      </p>

                      {active ? (
                        <div className="max-w-md space-y-1 pt-0.5">
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                            <span>{job.status === 'queued' ? '排队中，等待 Worker 领取…' : '正在处理…'}</span>
                            <span className="tabular-nums">{job.progress}%</span>
                          </div>
                          <Progress value={job.progress} label="任务处理进度" className="h-1.5" />
                        </div>
                      ) : null}

                      {job.status === 'failed' ? (
                        <p className="flex items-start gap-1.5 text-xs text-destructive">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="break-words">
                            {job.errorMessage ?? '任务处理失败'}
                            <span className="text-muted-foreground">
                              {job.errorCode ? `（错误码 ${job.errorCode}）` : ''}
                              {job.refunded ? ' · 额度已退回' : ''}
                            </span>
                          </span>
                        </p>
                      ) : null}

                      {job.status === 'cancelled' ? (
                        <p className="text-xs text-muted-foreground">
                          任务已取消{job.refunded ? `，已退回 ${formatCredits(job.costCredits)} 点额度` : ''}
                        </p>
                      ) : null}

                      {job.results.length > 0 ? (
                        <div className="flex items-center gap-2 pt-0.5">
                          {job.results.slice(0, 4).map((result) => (
                            <Link
                              key={result.id}
                              href={`/app/jobs/${job.id}`}
                              title={`查看结果 ${result.sortIndex + 1}`}
                              className="relative block h-12 w-12 overflow-hidden rounded-lg border border-border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <img
                                src={result.urls.thumbnail ?? result.urls.content}
                                alt={`${job.toolName}结果 ${result.sortIndex + 1}`}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            </Link>
                          ))}
                          {job.results.length > 4 ? (
                            <span className="text-xs text-muted-foreground">+{job.results.length - 4}</span>
                          ) : null}
                          <span className="text-[11px] text-muted-foreground">共 {job.results.length} 个结果</span>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
                    {active ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        loading={cancelling}
                        disabled={retrying}
                        onClick={() => void handleCancel(job)}
                      >
                        {!cancelling ? <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                        取消任务
                      </Button>
                    ) : null}
                    {job.status === 'failed' || job.status === 'cancelled' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        loading={retrying}
                        disabled={cancelling}
                        onClick={() => void handleRetry(job)}
                      >
                        {!retrying ? <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                        重试
                      </Button>
                    ) : null}
                    <Button type="button" variant={active ? 'ghost' : 'default'} size="sm" asChild>
                      <Link href={`/app/jobs/${job.id}`}>
                        查看详情
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {jobsQuery.isSuccess && jobs.length > 0 && jobsQuery.hasNextPage ? (
        <div className="flex justify-center pt-1">
          <Button
            type="button"
            variant="outline"
            loading={jobsQuery.isFetchingNextPage}
            onClick={() => void jobsQuery.fetchNextPage()}
          >
            加载更多任务
          </Button>
        </div>
      ) : null}
    </div>
  );
}
