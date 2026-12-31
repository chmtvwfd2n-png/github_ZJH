'use client';

import {
  PROMPT_FOCUSES,
  PROMPT_FOCUS_VALUES,
  PROMPT_PURPOSES,
  PROMPT_PURPOSE_VALUES,
  VIDEO_TO_PROMPT_COST,
  VIDEO_TO_PROMPT_TOOL_KEY,
  promptFocusLabel,
  promptPurposeLabel,
  videoToPromptInputSchema,
  type AssetDto,
  type JobDetailDto,
  type JobDto,
  type PromptFocus,
  type PromptPurpose,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { FlaskConical, ScanText, ShieldAlert, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import { JobResultPanel } from '@/components/generate/job-result-panel';
import { ReferenceAssetPicker } from '@/components/generate/reference-asset-picker';
import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState, FormError } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch, errorMessage } from '@/lib/api';
import { formatCredits } from '@/lib/format';
import { scrollToBlock } from '@/lib/motion';
import { useCreateJob, useJobEstimate } from '@/lib/queries';

/**
 * 视频反推提示词工作台（Mock 演示全流程）：
 * - 选择要分析的视频素材（必须属于当前工作空间且为视频素材）、复用目标与三选一分析重点
 * - 提交前实时显示服务端预估（固定 15 点/次）；**不解析视频画面、音频或字幕内容**
 * - 右侧/下方为任务进度与结果面板：结构化提示词模板（textContent，可复制）+ 结果卡片 PNG（演示水印）
 */
export function VideoPromptWorkbench() {
  const { workspace, me } = useWorkspace();
  const isReal = me.meta.engineMode === 'real';

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const createJob = useCreateJob(workspace.id);
  const [videoAsset, setVideoAsset] = useState<AssetDto | null>(null);
  const [purpose, setPurpose] = useState<PromptPurpose>('text-to-video');
  const [focus, setFocus] = useState<PromptFocus>('shot');
  const [formError, setFormError] = useState<string | null>(null);
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const clientRequestIdRef = useRef<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // 切换工作空间时重置表单与当前任务
  useEffect(() => {
    setVideoAsset(null);
    setPurpose('text-to-video');
    setFocus('shot');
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
        if (cancelled || job.workspaceId !== workspace.id || job.toolKey !== VIDEO_TO_PROMPT_TOOL_KEY) {
          return;
        }
        const input = (job.input ?? null) as { assetId?: unknown; purpose?: unknown; focus?: unknown } | null;
        if (!input) {
          return;
        }
        if (typeof input.purpose === 'string' && (PROMPT_PURPOSE_VALUES as readonly string[]).includes(input.purpose)) {
          setPurpose(input.purpose as PromptPurpose);
        }
        if (typeof input.focus === 'string' && (PROMPT_FOCUS_VALUES as readonly string[]).includes(input.focus)) {
          setFocus(input.focus as PromptFocus);
        }
        let notice = '已载入来源作品/任务的参数，可直接调整后重新生成。';
        if (typeof input.assetId === 'string') {
          try {
            const asset = await apiFetch<AssetDto>(`/assets/${input.assetId}`);
            if (!cancelled) {
              setVideoAsset(asset);
            }
          } catch {
            if (!cancelled) {
              setVideoAsset(null);
              notice = '已载入参数，但原视频已不可用，请重新选择要分析的视频。';
            }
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

  const buildInput = useCallback(
    (assetId: string): Record<string, unknown> => ({ assetId, purpose, focus }),
    [focus, purpose],
  );
  const currentInput = useMemo(() => buildInput(videoAsset?.id ?? ''), [buildInput, videoAsset]);
  const estimateInput = useMemo(() => buildInput(videoAsset?.id ?? ''), [buildInput, videoAsset]);
  const estimateValid = videoToPromptInputSchema.safeParse(estimateInput).success;
  const estimate = useJobEstimate(workspace.id, VIDEO_TO_PROMPT_TOOL_KEY, estimateInput, !isReal && estimateValid);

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
    const parsed = videoToPromptInputSchema.safeParse(currentInput);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setFormError(null);
    const clientRequestId = clientRequestIdRef.current ?? crypto.randomUUID();
    clientRequestIdRef.current = clientRequestId;
    try {
      const job = await createJob.mutateAsync({ toolKey: VIDEO_TO_PROMPT_TOOL_KEY, input: parsed.data, clientRequestId });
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
              <span className="text-muted-foreground">（每次固定占位价格 {VIDEO_TO_PROMPT_COST} 点）</span>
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
        <span>选择要分析的视频后显示预计消耗。</span>
      )}
    </div>
  );

  return (
    <div className="space-y-4 md:space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">视频反推提示词</h1>
          <Badge variant="success">可用（模拟演示）</Badge>
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          选择视频素材与复用目标、分析重点，提交后由后台 Worker 生成结构化提示词模板与结果卡片并展示进度。
        </p>
      </header>

      {isReal ? (
        <div className="flex items-start gap-3 rounded-2xl border border-destructive/25 bg-destructive-soft px-4 py-3.5 text-sm text-destructive">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">真实视频反推供应商尚未配置：</span>
            当前为真实模式（PROVIDER_MODE=real），提交与预估都会被服务端拒绝（PROVIDER_NOT_CONFIGURED），不会创建任务或扣费。请切换为模拟模式或等待管理员完成供应商接入。
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3.5 text-sm text-warning">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">当前为模拟演示（Mock）：</span>
            视频反推提示词<strong>不解析视频画面、音频或字幕内容</strong>，仅根据视频文件信息与所选复用目标/分析重点，生成确定性的结构化提示词模板与分镜/节奏拆解（写入任务结果文本），并输出结果卡片 PNG（带“演示结果 · MOCK · 非真实视频理解”水印与 EXIF/XMP 元数据）。
            <strong>不代表对视频内容的真实理解</strong>，请按实际视频修改后再使用；待分析的视频必须是当前工作空间的视频素材。任务消耗的额度为可配置的占位价格，不构成定价承诺。
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-6">
        <Card>
          <CardHeader>
            <CardTitle>创作参数</CardTitle>
            <CardDescription>选择要分析的视频，并指定提示词的复用目标与分析重点；输出为结构化文本模板 + 结果卡片图片。</CardDescription>
          </CardHeader>
          <CardContent>
            <form id="video-prompt-generation-form" onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
              {prefillNotice ? (
                <p role="status" className="rounded-lg border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs leading-relaxed text-primary">
                  {prefillNotice}
                </p>
              ) : null}
              <FormError message={formError} />

              <div className="space-y-2">
                <Label htmlFor="vp-video-upload">
                  要分析的视频 <span className="text-destructive">*</span>
                </Label>
                <ReferenceAssetPicker
                  workspaceId={workspace.id}
                  mediaKind="VIDEO"
                  value={videoAsset?.id ?? null}
                  onChange={(asset) => {
                    setVideoAsset(asset);
                    setFormError(null);
                  }}
                  disabled={createJob.isPending || isReal}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="vp-purpose">复用目标</Label>
                  <Select
                    id="vp-purpose"
                    value={purpose}
                    onChange={(event) => setPurpose(event.target.value as PromptPurpose)}
                    wrapperClassName="w-full"
                  >
                    {PROMPT_PURPOSES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="vp-focus">分析重点</Label>
                  <Select
                    id="vp-focus"
                    value={focus}
                    onChange={(event) => setFocus(event.target.value as PromptFocus)}
                    wrapperClassName="w-full"
                  >
                    {PROMPT_FOCUSES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                当前选择：复用目标「{promptPurposeLabel(purpose)}」· 分析重点「{promptFocusLabel(focus)}」。模拟模板会按这两个选项生成对应的提示词措辞与拆解建议；同一视频与选项的结果保持一致，便于复现。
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
                  icon={ScanText}
                  title="还没有生成任务"
                  description={`选择要分析的视频并设置复用目标与分析重点后点击“开始生成”，任务进度、结构化提示词模板（可复制）与结果卡片会显示在这里；完成后可预览、下载、保存到素材/作品或重新生成。当前选择：${promptPurposeLabel(purpose)} · ${promptFocusLabel(focus)}。`}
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
          form="video-prompt-generation-form"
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
