'use client';

import {
  REMIX_COST_PER_SECOND,
  REMIX_DEFAULT_DURATION_SECONDS,
  REMIX_DEFAULT_TRANSITION,
  REMIX_DURATION_OPTIONS,
  REMIX_MAX_ASSETS,
  REMIX_MIN_ASSETS,
  REMIX_TOOL_KEY,
  REMIX_TRANSITIONS,
  REMIX_TRANSITION_VALUES,
  VIDEO_ASPECT_RATIOS,
  VIDEO_ASPECT_RATIO_VALUES,
  VIDEO_CAPTION_MAX_LENGTH,
  VIDEO_DURATION_VALUES,
  remixInputSchema,
  remixTransitionLabel,
  videoAspectRatioLabel,
  type AssetDto,
  type JobDetailDto,
  type JobDto,
  type RemixDurationSeconds,
  type RemixTransition,
  type VideoAspectRatio,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Layers, ShieldAlert, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import { JobResultPanel } from '@/components/generate/job-result-panel';
import { RemixAssetPicker } from '@/components/generate/remix-asset-picker';
import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState, FormError } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch, errorMessage } from '@/lib/api';
import { formatCredits } from '@/lib/format';
import { scrollToBlock } from '@/lib/motion';
import { useCreateJob, useJobEstimate } from '@/lib/queries';

/**
 * 混剪工作台（Mock 演示全流程）：
 * - 选择 2–6 个图片/视频素材（按选择顺序成为片段，可上传新素材或从素材库选择，可调整顺序/移除）
 * - 设置画面比例、成片总时长（4/6/8 秒，按片段均分）、转场方式与可选画面字幕
 * - 提交前实时显示服务端预估（12 点/秒占位价格）；**不解析/不剪辑真实视频画面，无音轨**
 * - 右侧/下方为任务进度与结果面板：演示视频（图片镜头运动示意 + 视频占位卡）+ 演示水印
 */
export function RemixWorkbench() {
  const { workspace, me } = useWorkspace();
  const isReal = me.meta.engineMode === 'real';

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const createJob = useCreateJob(workspace.id);
  const [selectedAssets, setSelectedAssets] = useState<AssetDto[]>([]);
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [durationSeconds, setDurationSeconds] = useState<RemixDurationSeconds>(REMIX_DEFAULT_DURATION_SECONDS);
  const [transition, setTransition] = useState<RemixTransition>(REMIX_DEFAULT_TRANSITION);
  const [caption, setCaption] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const clientRequestIdRef = useRef<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // 切换工作空间时重置表单与当前任务
  useEffect(() => {
    setSelectedAssets([]);
    setAspectRatio('16:9');
    setDurationSeconds(REMIX_DEFAULT_DURATION_SECONDS);
    setTransition(REMIX_DEFAULT_TRANSITION);
    setCaption('');
    setFormError(null);
    setPrefillNotice(null);
    setActiveJobId(null);
    clientRequestIdRef.current = null;
  }, [workspace.id]);

  // “再次创作”：从 ?fromJob=<任务ID> 读取原始输入并预填表单（仅当前工作空间成员可读取）
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const fromJob = params.get('fromJob');
    if (!fromJob) {
      return;
    }
    let cancelled = false;
    const applyPrefill = async (): Promise<void> => {
      try {
        const job = await apiFetch<JobDetailDto>(`/jobs/${encodeURIComponent(fromJob)}`);
        if (cancelled || job.workspaceId !== workspace.id || job.toolKey !== REMIX_TOOL_KEY) {
          return;
        }
        const input = (job.input ?? null) as {
          assetIds?: unknown;
          aspectRatio?: unknown;
          durationSeconds?: unknown;
          transition?: unknown;
          caption?: unknown;
        } | null;
        if (!input) {
          return;
        }
        if (typeof input.aspectRatio === 'string' && (VIDEO_ASPECT_RATIO_VALUES as readonly string[]).includes(input.aspectRatio)) {
          setAspectRatio(input.aspectRatio as VideoAspectRatio);
        }
        if (
          typeof input.durationSeconds === 'number' &&
          (VIDEO_DURATION_VALUES as readonly number[]).includes(input.durationSeconds)
        ) {
          setDurationSeconds(input.durationSeconds as RemixDurationSeconds);
        }
        if (typeof input.transition === 'string' && (REMIX_TRANSITION_VALUES as readonly string[]).includes(input.transition)) {
          setTransition(input.transition as RemixTransition);
        }
        if (typeof input.caption === 'string') {
          setCaption(input.caption);
        }
        let notice = '已载入来源作品/任务的参数，可直接调整后重新生成。';
        const ids = Array.isArray(input.assetIds)
          ? input.assetIds.filter((id): id is string => typeof id === 'string')
          : [];
        if (ids.length > 0) {
          const fetched = await Promise.all(
            ids.map(async (id) => {
              try {
                const asset = await apiFetch<AssetDto>(`/assets/${id}`);
                return asset.kind === 'IMAGE' || asset.kind === 'VIDEO' ? asset : null;
              } catch {
                return null;
              }
            }),
          );
          if (cancelled) {
            return;
          }
          const available = fetched.filter((asset): asset is AssetDto => asset !== null);
          setSelectedAssets(available);
          if (available.length < ids.length) {
            notice = `已载入参数，但有 ${ids.length - available.length} 个原素材已不可用，请重新选择素材。`;
          }
        }
        if (cancelled) {
          return;
        }
        setFormError(null);
        setPrefillNotice(notice);
        clientRequestIdRef.current = null;
        params.delete('fromJob');
        const query = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
      } catch {
        // 来源任务不存在或无权访问：忽略预填
      }
    };
    void applyPrefill();
    return () => {
      cancelled = true;
    };
  }, [workspace.id]);

  const trimmedCaption = caption.trim();
  const buildInput = useCallback(
    (assetIds: string[]): Record<string, unknown> => ({
      assetIds,
      aspectRatio,
      durationSeconds,
      transition,
      ...(trimmedCaption ? { caption: trimmedCaption } : {}),
    }),
    [aspectRatio, durationSeconds, transition, trimmedCaption],
  );
  const assetIds = useMemo(() => selectedAssets.map((asset) => asset.id), [selectedAssets]);
  const currentInput = useMemo(() => buildInput(assetIds), [assetIds, buildInput]);
  const estimateValid = remixInputSchema.safeParse(currentInput).success;
  const estimate = useJobEstimate(workspace.id, REMIX_TOOL_KEY, currentInput, !isReal && estimateValid);

  const scrollToPanel = (): void => {
    window.setTimeout(() => {
      scrollToBlock(panelRef.current);
    }, 60);
  };

  const handleSubmit = async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault();
    if (createJob.isPending || isReal) {
      return;
    }
    const parsed = remixInputSchema.safeParse(currentInput);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setFormError(null);
    const clientRequestId = clientRequestIdRef.current ?? crypto.randomUUID();
    clientRequestIdRef.current = clientRequestId;
    try {
      const job = await createJob.mutateAsync({ toolKey: REMIX_TOOL_KEY, input: parsed.data, clientRequestId });
      clientRequestIdRef.current = null;
      setActiveJobId(job.id);
      toast({
        title: '任务已提交',
        description: `已扣除 ${formatCredits(job.costCredits)} 点额度，正在等待 Worker 处理（模拟任务）`,
        variant: 'success',
      });
      scrollToPanel();
    } catch (error) {
      const keepRequestId = error instanceof ApiError && (error.status === 0 || error.status >= 500);
      if (!keepRequestId) {
        clientRequestIdRef.current = null;
      }
      if (error instanceof ApiError && error.code === 'INSUFFICIENT_CREDITS') {
        void queryClient.invalidateQueries({ queryKey: ['workspace', workspace.id] });
      }
      setFormError(errorMessage(error, '提交失败，请稍后重试'));
    }
  };

  const handleRegenerate = async (detail: JobDetailDto): Promise<void> => {
    if (createJob.isPending) {
      return;
    }
    try {
      const job = await createJob.mutateAsync({
        toolKey: detail.toolKey,
        input: detail.input,
        clientRequestId: crypto.randomUUID(),
        retryOfJobId: detail.id,
      });
      setActiveJobId(job.id);
      setFormError(null);
      toast({ title: '已提交重新生成', description: `新任务已扣除 ${formatCredits(job.costCredits)} 点额度`, variant: 'success' });
      scrollToPanel();
    } catch (error) {
      toast({ title: '重新生成失败', description: errorMessage(error, '请稍后重试'), variant: 'error' });
    }
  };

  const handleRetryCreated = (job: JobDto): void => {
    setActiveJobId(job.id);
    scrollToPanel();
  };

  const estimateData = estimate.data;
  const insufficient = Boolean(estimateData && !estimateData.sufficient);
  const submitDisabled = isReal || insufficient;
  const imageCount = selectedAssets.filter((asset) => asset.kind === 'IMAGE').length;
  const videoCount = selectedAssets.filter((asset) => asset.kind === 'VIDEO').length;

  const estimateSummary = (
    <div className="space-y-1 text-xs text-muted-foreground" aria-live="polite">
      {isReal ? (
        <span>真实供应商未配置，当前无法提交任务。</span>
      ) : estimate.isFetching && !estimateData ? (
        <span>正在计算预计消耗…</span>
      ) : estimateData ? (
        <>
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>
              预计消耗 <strong className="font-semibold text-foreground">{formatCredits(estimateData.costCredits)}</strong> 点
              <span className="text-muted-foreground">
                （{durationSeconds} 秒 × 占位单价 {REMIX_COST_PER_SECOND} 点/秒，与素材数量无关）
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>当前可用 {formatCredits(estimateData.availableCredits)} 点</span>
          </span>
          {!estimateData.sufficient ? (
            <span className="block text-destructive">
              额度不足，还差 {formatCredits(estimateData.costCredits - estimateData.availableCredits)} 点。请先查看
              <Link href="/app/plans" className="mx-1 font-medium underline underline-offset-2">
                额度与套餐
              </Link>
              （支付暂未开放）。
            </span>
          ) : null}
        </>
      ) : estimate.isError ? (
        <span className="text-destructive">{errorMessage(estimate.error, '预计消耗计算失败')}</span>
      ) : (
        <span>
          选择 {REMIX_MIN_ASSETS}–{REMIX_MAX_ASSETS} 个素材后显示预计消耗。
        </span>
      )}
    </div>
  );

  return (
    <div className="space-y-4 md:space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">混剪</h1>
          <Badge variant="success">可用（模拟演示）</Badge>
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          选择多个图片与视频素材，按片段顺序设置比例、时长与转场，提交后由后台 Worker 合成演示视频并展示进度。
        </p>
      </header>

      {isReal ? (
        <div className="flex items-start gap-3 rounded-2xl border border-destructive/25 bg-destructive-soft px-4 py-3.5 text-sm text-destructive">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">真实混剪供应商尚未配置：</span>
            当前为真实模式（PROVIDER_MODE=real），提交与预估都会被服务端拒绝（PROVIDER_NOT_CONFIGURED），不会创建任务或扣费。请切换为模拟模式或等待管理员完成供应商接入。
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3.5 text-sm text-warning">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">当前为模拟演示（Mock）：</span>
            混剪会把 {REMIX_MIN_ASSETS}–{REMIX_MAX_ASSETS} 个素材按顺序合成为<strong>无音轨的演示视频</strong>——图片素材以原图为底图做镜头缩放/平移运动示意，
            视频素材仅显示“视频素材占位卡”（<strong>不读取、不解析、不剪辑真实视频画面</strong>），并叠加“演示结果 · MOCK · 非真实混剪成片”水印与视频元数据；
            <strong>不代表真实剪辑成片</strong>，暂不支持音频素材、背景音乐与真实转场特效。任务消耗的额度为可配置的占位价格，不构成定价承诺。
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-6">
        <Card>
          <CardHeader>
            <CardTitle>创作参数</CardTitle>
            <CardDescription>选择 2–6 个图片/视频素材并按顺序排列，设置画面比例、总时长、转场与可选字幕。</CardDescription>
          </CardHeader>
          <CardContent>
            <form id="remix-generation-form" onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
              {prefillNotice ? (
                <p role="status" className="rounded-lg border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs leading-relaxed text-primary">
                  {prefillNotice}
                </p>
              ) : null}
              <FormError message={formError} />

              <div className="space-y-2">
                <Label htmlFor="remix-image-upload">
                  混剪素材 <span className="text-destructive">*</span>
                </Label>
                <RemixAssetPicker
                  workspaceId={workspace.id}
                  value={selectedAssets}
                  onChange={(assets) => {
                    setSelectedAssets(assets);
                    setFormError(null);
                  }}
                  disabled={createJob.isPending || isReal}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="rm-aspect-ratio">画面比例</Label>
                  <Select
                    id="rm-aspect-ratio"
                    value={aspectRatio}
                    onChange={(event) => setAspectRatio(event.target.value as VideoAspectRatio)}
                    wrapperClassName="w-full"
                  >
                    {VIDEO_ASPECT_RATIOS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rm-duration">成片总时长（按片段均分）</Label>
                  <Select
                    id="rm-duration"
                    value={String(durationSeconds)}
                    onChange={(event) => setDurationSeconds(Number(event.target.value) as RemixDurationSeconds)}
                    wrapperClassName="w-full"
                  >
                    {REMIX_DURATION_OPTIONS.map((value) => (
                      <option key={value} value={value}>
                        {value} 秒（{value * REMIX_COST_PER_SECOND} 点）
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rm-transition">转场方式</Label>
                  <Select
                    id="rm-transition"
                    value={transition}
                    onChange={(event) => setTransition(event.target.value as RemixTransition)}
                    wrapperClassName="w-full"
                  >
                    {REMIX_TRANSITIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="rm-caption">画面字幕（可选）</Label>
                  <Input
                    id="rm-caption"
                    value={caption}
                    maxLength={VIDEO_CAPTION_MAX_LENGTH}
                    onChange={(event) => setCaption(event.target.value)}
                    placeholder="叠加在每段画面底部，最多 40 字"
                  />
                </div>
              </div>

              <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                当前选择：共 {selectedAssets.length} 个素材（图片 {imageCount} 个 · 视频 {videoCount} 个）· {videoAspectRatioLabel(aspectRatio)} · {durationSeconds} 秒 ·{' '}
                {remixTransitionLabel(transition)}
                {trimmedCaption ? ` · 字幕“${trimmedCaption}”` : ' · 无字幕'}。总时长会尽量均分给每个片段（余数帧分给靠前的片段）；
                模拟成片中视频素材只显示占位卡，不会剪辑真实视频画面。
              </p>

              <div className="hidden space-y-3 border-t border-border pt-4 lg:block">
                {estimateSummary}
                <Button type="submit" size="lg" className="w-full" loading={createJob.isPending} disabled={submitDisabled}>
                  {!createJob.isPending ? <Sparkles className="h-4 w-4" aria-hidden="true" /> : null}
                  {createJob.isPending ? '正在提交…' : '开始生成'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <div ref={panelRef} className="scroll-mt-20 space-y-3">
          {activeJobId ? (
            <JobResultPanel
              key={activeJobId}
              workspaceId={workspace.id}
              jobId={activeJobId}
              onRegenerate={(detail) => void handleRegenerate(detail)}
              onRetryCreated={handleRetryCreated}
              regeneratePending={createJob.isPending}
            />
          ) : (
            <Card>
              <CardContent className="p-5 md:p-6">
                <EmptyState
                  icon={Layers}
                  title="还没有生成任务"
                  description={`选择至少 ${REMIX_MIN_ASSETS} 个图片或视频素材并设置比例、时长与转场后点击“开始生成”，任务进度与演示视频会显示在这里；完成后可预览、下载、保存到素材/作品或重新生成。当前选择：${selectedAssets.length} 个素材 · ${videoAspectRatioLabel(aspectRatio)} · ${durationSeconds} 秒 · ${remixTransitionLabel(transition)}。`}
                  className="bg-background py-12"
                />
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* 手机端：底部吸附提交栏（预计消耗 + 开始生成） */}
      <div className="sticky bottom-[76px] z-30 space-y-2 rounded-2xl border border-border bg-card/95 p-3 shadow-card backdrop-blur lg:hidden">
        {estimateSummary}
        <Button
          type="submit"
          form="remix-generation-form"
          size="lg"
          className="h-12 w-full"
          loading={createJob.isPending}
          disabled={submitDisabled}
        >
          {!createJob.isPending ? <Sparkles className="h-4 w-4" aria-hidden="true" /> : null}
          {createJob.isPending ? '正在提交…' : '开始生成'}
        </Button>
      </div>
    </div>
  );
}
