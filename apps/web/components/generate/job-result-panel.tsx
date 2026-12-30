'use client';

import {
  AVATAR_TOOL_KEY,
  IMAGE_TO_VIDEO_TOOL_KEY,
  REMIX_TOOL_KEY,
  TEXT_TO_VIDEO_TOOL_KEY,
  UPSCALE_TOOL_KEY,
  VIDEO_TO_PROMPT_TOOL_KEY,
  isTerminalJobStatus,
  jobStatusLabel,
  type JobDetailDto,
  type JobDto,
  type JobResultTarget,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  FolderHeart,
  ImageDown,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { ResultPreviewDialog } from '@/components/generate/result-preview-dialog';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/api';
import { formatCredits, formatDateTime } from '@/lib/format';
import { copyButtonLabel, copyTextFromJobDetail, isVideoResult } from '@/lib/image-generation';
import { JOB_STATUS_BADGE_VARIANT } from '@/lib/jobs';
import { queryKeys, useCancelJob, useJob, useRetryJob, useSaveJobResult } from '@/lib/queries';
import { cn } from '@/lib/utils';

/**
 * 任务进度与结果面板：
 * - 1.5 秒轮询任务详情，进入终态后停止轮询并刷新额度/流水/素材用量
 * - 成功：结果网格（预览、下载、保存到素材/作品）、复制提示词、重新生成
 * - 失败/取消：展示原因与退款说明，可重试（创建新任务并重新扣费）
 */
export function JobResultPanel({
  workspaceId,
  jobId,
  onRegenerate,
  onRetryCreated,
  regeneratePending = false,
}: {
  workspaceId: string;
  jobId: string;
  onRegenerate: (detail: JobDetailDto) => void;
  onRetryCreated: (job: JobDto) => void;
  regeneratePending?: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const jobQuery = useJob(workspaceId, jobId);
  const cancelJob = useCancelJob(workspaceId);
  const retryJob = useRetryJob(workspaceId);
  const saveResult = useSaveJobResult(workspaceId);
  const [previewResultId, setPreviewResultId] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const invalidatedRef = useRef<string | null>(null);
  const promptRef = useRef<string>('');

  const job = jobQuery.data;

  useEffect(() => {
    if (!job || !isTerminalJobStatus(job.status)) {
      return;
    }
    const marker = `${job.id}:${job.status}`;
    if (invalidatedRef.current === marker) {
      return;
    }
    invalidatedRef.current = marker;
    void queryClient.invalidateQueries({ queryKey: queryKeys.usage(workspaceId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.jobs(workspaceId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.ledger(workspaceId, 'ALL') });
  }, [job, queryClient, workspaceId]);

  if (jobQuery.isPending) {
    return (
      <Card aria-busy="true" aria-label="正在加载任务">
        <CardHeader>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-64" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-16 w-full rounded-xl" />
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="aspect-square w-full rounded-xl" />
          </div>
        </CardContent>
      </Card>
    );
  }

  if (jobQuery.isError || !job) {
    return (
      <Card>
        <CardContent className="pt-5 md:pt-6">
          <ErrorState
            title="任务详情加载失败"
            description={jobQuery.error instanceof Error ? jobQuery.error.message : '请稍后重试。'}
            onRetry={() => void jobQuery.refetch()}
            retrying={jobQuery.isFetching}
          />
        </CardContent>
      </Card>
    );
  }

  const isActive = job.status === 'queued' || job.status === 'running';
  const results = job.results;
  // 输入中没有提示词的工具（如视频反推提示词）以结果的 textContent 作为可复制文案
  const copyText = copyTextFromJobDetail(job, results.find((item) => item.textContent)?.textContent ?? '');
  promptRef.current = copyText;
  const copyLabel = copyButtonLabel(job.toolKey);
  const copyName = copyLabel.replace(/^复制/, '');
  const previewResult = previewResultId ? results.find((item) => item.id === previewResultId) ?? null : null;

  const handleCopyPrompt = async (): Promise<void> => {
    const text = promptRef.current;
    if (!text) {
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `${copyName}已复制`, variant: 'success' });
    } catch {
      toast({ title: '复制失败', description: '当前浏览器不允许访问剪贴板，请手动选择并复制。', variant: 'error' });
    }
  };

  const handleCancel = async (): Promise<void> => {
    try {
      await cancelJob.mutateAsync(job.id);
      toast({ title: '任务已取消，额度已退回', variant: 'success' });
    } catch (error) {
      toast({ title: '取消失败', description: errorMessage(error, '请刷新后重试'), variant: 'error' });
    }
  };

  const handleRetry = async (): Promise<void> => {
    try {
      const next = await retryJob.mutateAsync(job.id);
      toast({ title: '已创建重试任务', description: `新任务 ${next.id.slice(0, 8)} 已排队，预计消耗 ${next.costCredits} 点`, variant: 'success' });
      onRetryCreated(next);
    } catch (error) {
      toast({ title: '重试失败', description: errorMessage(error, '请稍后重试'), variant: 'error' });
    }
  };

  const handleSave = async (resultId: string, target: JobResultTarget): Promise<void> => {
    setSavingKey(`${resultId}:${target}`);
    try {
      await saveResult.mutateAsync({ jobId: job.id, resultId, targets: [target] });
      toast({
        title: target === 'WORK' ? '已保存到作品（同时保存到素材库）' : '已保存到素材库',
        variant: 'success',
      });
    } catch (error) {
      toast({ title: '保存失败', description: errorMessage(error, '保存失败，请稍后重试'), variant: 'error' });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex flex-wrap items-center gap-2">
              任务进度与结果
              <Badge variant={JOB_STATUS_BADGE_VARIANT[job.status]}>{jobStatusLabel(job.status)}</Badge>
              {job.isDemo ? <DemoBadge label="演示任务 · 模拟生成" /> : null}
            </CardTitle>
            <CardDescription className="mt-1">
              提交于 {formatDateTime(job.createdAt)} · 消耗 {formatCredits(job.costCredits)} 点
              {job.refunded ? '（已退回）' : ''}
              {job.retryOfJobId ? ` · 由任务 ${job.retryOfJobId.slice(0, 8)} 重新发起` : ''}
            </CardDescription>
          </div>
          <span className="rounded-lg bg-muted px-2 py-1 font-mono text-[11px] text-muted-foreground" title={job.id}>
            任务 {job.id.slice(0, 8)}
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isActive ? (
          <div className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-4" role="status" aria-live="polite">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium text-foreground">
                {job.status === 'queued' ? '排队中，等待 Worker 领取…' : '正在处理…'}
              </span>
              <span className="tabular-nums text-muted-foreground">{job.progress}%</span>
            </div>
            <Progress value={job.progress} label="任务处理进度" />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">页面每 1.5 秒自动刷新进度，完成后停止轮询；离开页面后任务仍会在后台继续。</p>
              <Button type="button" variant="outline" size="sm" loading={cancelJob.isPending} onClick={() => void handleCancel()}>
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                取消任务
              </Button>
            </div>
          </div>
        ) : null}

        {job.status === 'failed' ? (
          <div role="alert" className="space-y-3 rounded-xl border border-destructive/25 bg-destructive-soft/70 p-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">生成失败</p>
                <p className="mt-1 break-words text-sm text-muted-foreground">{job.errorMessage ?? '任务处理失败，请稍后重试。'}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  错误码：{job.errorCode ?? 'UNKNOWN'}
                  {job.refunded ? ` · 已退回 ${formatCredits(job.costCredits)} 点额度` : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" loading={retryJob.isPending} onClick={() => void handleRetry()}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                重试（创建新任务）
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">重试会创建一个新任务，按当前价格重新计价并扣费；失败的任务保持终态以便追溯。</p>
          </div>
        ) : null}

        {job.status === 'cancelled' ? (
          <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
            <div className="flex items-start gap-2.5">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-foreground">任务已取消</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {job.refunded ? `已退回 ${formatCredits(job.costCredits)} 点额度。` : '任务未产生消耗。'}可重新发起生成。
                </p>
              </div>
            </div>
            <Button type="button" variant="outline" loading={retryJob.isPending} onClick={() => void handleRetry()}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              重试（创建新任务）
            </Button>
          </div>
        ) : null}

        {job.status === 'succeeded' ? (
          <>
            {results.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
                任务已完成，但没有可展示的结果产物。
              </p>
            ) : (
              <div className={cn('grid gap-3', results.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
                {results.map((result) => {
                  const savingAsset = savingKey === `${result.id}:ASSET`;
                  const savingWork = savingKey === `${result.id}:WORK`;
                  const busy = savingKey !== null;
                  const videoResult = isVideoResult(result);
                  return (
                    <div key={result.id} className="overflow-hidden rounded-xl border border-border bg-card">
                      <button
                        type="button"
                        onClick={() => setPreviewResultId(result.id)}
                        aria-label={`预览结果 ${result.sortIndex + 1}${result.isDemo ? ` · ${videoResult ? '演示结果' : '演示生成'} · 模拟生成` : ''}`}
                        className="relative block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <img
                          src={result.urls.thumbnail ?? result.urls.content}
                          alt={`${job.toolName}结果 ${result.sortIndex + 1}（演示生成）`}
                          className="aspect-square w-full bg-muted object-cover"
                        />
                        {videoResult ? (
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                            <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-slate-950/60 text-white shadow-sm">
                              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                            </span>
                          </span>
                        ) : null}
                        {result.isDemo ? (
                          <span aria-hidden="true" className="absolute left-2 top-2">
                            <DemoBadge label={videoResult ? '演示结果 · 模拟生成' : '演示生成 · 模拟生成'} />
                          </span>
                        ) : null}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 p-2.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => setPreviewResultId(result.id)}
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          预览
                        </Button>
                        <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs" asChild>
                          <a href={result.urls.download} download>
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            下载
                          </a>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs"
                          loading={savingAsset}
                          disabled={busy || Boolean(result.savedAssetId)}
                          onClick={() => void handleSave(result.id, 'ASSET')}
                        >
                          {result.savedAssetId ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <ImageDown className="h-3.5 w-3.5" aria-hidden="true" />}
                          {result.savedAssetId ? '已存素材' : '存素材'}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs"
                          loading={savingWork}
                          disabled={busy || Boolean(result.savedWorkId)}
                          onClick={() => void handleSave(result.id, 'WORK')}
                        >
                          {result.savedWorkId ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <FolderHeart className="h-3.5 w-3.5" aria-hidden="true" />}
                          {result.savedWorkId ? '已存作品' : '存作品'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {results
              .filter((item) => item.textContent)
              .map((item) => (
                <div key={`text-${item.id}`} className="rounded-xl border border-border bg-muted/30 p-3">
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                    {job.toolKey === VIDEO_TO_PROMPT_TOOL_KEY ? '反推提示词模板（结构化文本 · 模拟，不解析视频内容）' : '结果文本'}
                  </p>
                  <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-foreground">
                    {item.textContent}
                  </pre>
                </div>
              ))}

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <Button type="button" variant="outline" onClick={() => void handleCopyPrompt()} disabled={!copyText}>
                <Copy className="h-4 w-4" aria-hidden="true" />
                {copyLabel}
              </Button>
              <Button type="button" loading={regeneratePending} onClick={() => onRegenerate(job)}>
                {!regeneratePending ? <RefreshCw className="h-4 w-4" aria-hidden="true" /> : null}
                重新生成
              </Button>
              <Button type="button" variant="ghost" asChild>
                <a href="/app/assets">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  去素材库查看已保存素材
                </a>
              </Button>
              <p className="w-full text-xs text-muted-foreground">
                重新生成会创建新任务并重新计价扣费；“保存到作品”会同时把结果保存到素材库，并归入同一作品，可在“作品库”中统一查看。
              </p>
              {job.toolKey === AVATAR_TOOL_KEY ? (
                <p className="w-full rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">
                  这是本地程序合成的演示视频（Mock）：仅字幕排版示意与模拟波形条，带“演示结果 · MOCK · 非真实数字人”水印与视频元数据，不包含真实口播语音与真实数字人口型，不代表真实 AI 生成效果。
                </p>
              ) : null}
              {job.toolKey === TEXT_TO_VIDEO_TOOL_KEY ? (
                <p className="w-full rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">
                  这是本地程序合成的演示视频（Mock）：画面为动态图形与文字排版示意（最多 3 个镜头），带“演示结果 · MOCK · 非真实 AI 生成”水印与视频元数据，不是真实 AI 视频，不代表真实 AI 生成效果。
                </p>
              ) : null}
              {job.toolKey === IMAGE_TO_VIDEO_TOOL_KEY ? (
                <p className="w-full rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">
                  这是本地程序合成的演示视频（Mock）：以参考图为底图叠加风格色调与镜头缩放/平移运动，并叠加文字排版示意与可选字幕条，带“演示结果 · MOCK · 非真实 AI 生成”水印与视频元数据，不是真实 AI 视频，不代表真实 AI 生成效果。
                </p>
              ) : null}
              {job.toolKey === UPSCALE_TOOL_KEY ? (
                <p className="w-full rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">
                  这是本地程序放大与锐化的演示图片（Mock）：Lanczos3 重采样 + 可选锐化，带“演示生成 · MOCK · 本地放大非 AI 超分”水印与 EXIF/XMP 元数据，不是 AI 超分，不会凭空补出真实细节。
                </p>
              ) : null}
              {job.toolKey === VIDEO_TO_PROMPT_TOOL_KEY ? (
                <p className="w-full rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">
                  这是本地程序生成的模拟反推模板与结果卡片（Mock）：不解析视频画面、音频或字幕内容，仅根据文件信息与所选复用目标/分析重点生成确定性结构化提示词模板（示意镜头数 3–5 个），带“演示结果 · MOCK · 非真实视频理解”水印与 EXIF/XMP 元数据，不代表真实视频理解效果。
                </p>
              ) : null}
              {job.toolKey === REMIX_TOOL_KEY ? (
                <p className="w-full rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">
                  这是本地程序合成的演示视频（Mock）：按所选顺序组合 2–6 个素材，图片素材做镜头缩放/平移运动示意，视频素材仅显示占位卡（不读取、不解析、不剪辑真实视频画面），无音轨；带“演示结果 · MOCK · 非真实混剪成片”水印与视频元数据，不代表真实剪辑成片。
                </p>
              ) : null}
            </div>
          </>
        ) : null}
      </CardContent>

      <ResultPreviewDialog
        result={previewResult}
        job={job}
        onClose={() => setPreviewResultId(null)}
        onSave={(resultId, target) => void handleSave(resultId, target)}
        savingKey={savingKey}
      />
    </Card>
  );
}
