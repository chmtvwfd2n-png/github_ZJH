'use client';

import {
  UPSCALE_DEFAULT_FACTOR,
  UPSCALE_FACTORS,
  UPSCALE_MAX_OUTPUT_EDGE,
  UPSCALE_SHARPEN_DEFAULT,
  UPSCALE_SHARPEN_MAX,
  UPSCALE_SHARPEN_MIN,
  UPSCALE_SHARPEN_STEP,
  UPSCALE_TOOL_KEY,
  upscaleCost,
  upscaleInputSchema,
  upscaleTargetSize,
  type AssetDto,
  type JobDetailDto,
  type JobDto,
  type UpscaleFactor,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { FlaskConical, ShieldAlert, Sparkles, Wand2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import { JobResultPanel } from '@/components/generate/job-result-panel';
import { ReferenceAssetPicker } from '@/components/generate/reference-asset-picker';
import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { EmptyState, FormError } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch, errorMessage } from '@/lib/api';
import { formatCredits } from '@/lib/format';
import { scrollToBlock } from '@/lib/motion';
import { useCreateJob, useJobEstimate } from '@/lib/queries';
import { cn } from '@/lib/utils';

function clampSharpen(raw: number): number {
  if (!Number.isFinite(raw)) {
    return UPSCALE_SHARPEN_DEFAULT;
  }
  const clamped = Math.min(UPSCALE_SHARPEN_MAX, Math.max(UPSCALE_SHARPEN_MIN, raw));
  return Math.round(clamped * 100) / 100;
}

/**
 * 高清修复工作台（Mock 演示全流程）：
 * - 待修复图片（必须属于当前工作空间且为图片素材）+ 放大倍数（2× / 4×）+ 锐化强度（0–1）
 * - 提交前实时显示服务端预估消耗与输出尺寸估算；提交前展示本地放大（Lanczos3 + 可选锐化）演示说明
 * - 右侧/下方为任务进度与结果面板（轮询、预览、下载、保存到素材/作品、重新生成、失败重试）
 */
export function UpscaleWorkbench() {
  const { workspace, me } = useWorkspace();
  const isReal = me.meta.engineMode === 'real';

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const createJob = useCreateJob(workspace.id);
  const [referenceAsset, setReferenceAsset] = useState<AssetDto | null>(null);
  const [factor, setFactor] = useState<UpscaleFactor>(UPSCALE_DEFAULT_FACTOR);
  const [sharpen, setSharpen] = useState<number>(UPSCALE_SHARPEN_DEFAULT);
  const [formError, setFormError] = useState<string | null>(null);
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const clientRequestIdRef = useRef<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // 切换工作空间时重置表单与当前任务
  useEffect(() => {
    setReferenceAsset(null);
    setFactor(UPSCALE_DEFAULT_FACTOR);
    setSharpen(UPSCALE_SHARPEN_DEFAULT);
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
        if (cancelled || job.workspaceId !== workspace.id || job.toolKey !== UPSCALE_TOOL_KEY) {
          return;
        }
        const input = (job.input ?? null) as { assetId?: unknown; factor?: unknown; sharpen?: unknown } | null;
        if (!input) {
          return;
        }
        if (input.factor === 2 || input.factor === 4) {
          setFactor(input.factor);
        }
        if (typeof input.sharpen === 'number') {
          setSharpen(clampSharpen(input.sharpen));
        }
        let notice = '已载入来源作品/任务的参数，可直接调整后重新生成。';
        if (typeof input.assetId === 'string') {
          try {
            const asset = await apiFetch<AssetDto>(`/assets/${input.assetId}`);
            if (!cancelled) {
              setReferenceAsset(asset);
            }
          } catch {
            if (!cancelled) {
              setReferenceAsset(null);
              notice = '已载入参数，但原图片已不可用，请重新选择要修复的图片。';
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
    (assetId: string): Record<string, unknown> => ({ assetId, factor, sharpen }),
    [factor, sharpen],
  );
  const currentInput = useMemo(() => buildInput(referenceAsset?.id ?? ''), [buildInput, referenceAsset]);
  const estimateInput = useMemo(() => buildInput(referenceAsset?.id ?? ''), [buildInput, referenceAsset]);
  const estimateValid = upscaleInputSchema.safeParse(estimateInput).success;
  const estimate = useJobEstimate(workspace.id, UPSCALE_TOOL_KEY, estimateInput, !isReal && estimateValid);

  const targetSize =
    referenceAsset?.width && referenceAsset?.height ? upscaleTargetSize(referenceAsset.width, referenceAsset.height, factor) : null;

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
    const parsed = upscaleInputSchema.safeParse(currentInput);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setFormError(null);
    const clientRequestId = clientRequestIdRef.current ?? crypto.randomUUID();
    clientRequestIdRef.current = clientRequestId;
    try {
      const job = await createJob.mutateAsync({ toolKey: UPSCALE_TOOL_KEY, input: parsed.data, clientRequestId });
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
              <span className="text-muted-foreground">（{factor}× 放大，{factor === 2 ? '2× = 10 点' : '4× = 20 点'}）</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>当前可用 {formatCredits(estimateData.availableCredits)} 点</span>
          </span>
          {targetSize ? (
            <span className="block">
              原图 {referenceAsset?.width}×{referenceAsset?.height} → 输出约 {targetSize.width}×{targetSize.height}
              {targetSize.capped ? `（长边超过 ${UPSCALE_MAX_OUTPUT_EDGE}，按长边上限等比截断为 ${targetSize.scale}×）` : ''}
            </span>
          ) : null}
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
        <span>选择要修复的图片后显示预计消耗。</span>
      )}
    </div>
  );

  return (
    <div className="space-y-4 md:space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">高清修复</h1>
          <Badge variant="success">可用（模拟演示）</Badge>
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          选择要修复的图片素材，设置放大倍数（2× / 4×）与锐化强度，提交后由后台 Worker 本地放大并展示结果。
        </p>
      </header>

      {isReal ? (
        <div className="flex items-start gap-3 rounded-2xl border border-destructive/25 bg-destructive-soft px-4 py-3.5 text-sm text-destructive">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">真实高清修复供应商尚未配置：</span>
            当前为真实模式（PROVIDER_MODE=real），提交与预估都会被服务端拒绝（PROVIDER_NOT_CONFIGURED），不会创建任务或扣费。请切换为模拟模式或等待管理员完成供应商接入。
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3.5 text-sm text-warning">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">当前为模拟演示（Mock）：</span>
            高清修复结果由本地程序使用 Lanczos3 重采样放大并可选锐化，带“演示生成 · MOCK · 本地放大非 AI 超分”水印与 EXIF/XMP 元数据；
            <strong>不是 AI 超分，不会凭空补出真实细节</strong>，也不会调用任何外部 AI 服务。待修复图片必须是当前工作空间的图片素材，输出长边上限为 {UPSCALE_MAX_OUTPUT_EDGE}px（超出时等比截断）。任务消耗的额度为可配置的占位价格，不构成定价承诺。
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-6">
        <Card>
          <CardHeader>
            <CardTitle>创作参数</CardTitle>
            <CardDescription>选择待修复图片，设置放大倍数与锐化强度；输出为 PNG 图片（带演示水印）。</CardDescription>
          </CardHeader>
          <CardContent>
            <form id="upscale-generation-form" onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
              {prefillNotice ? (
                <p role="status" className="rounded-lg border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs leading-relaxed text-primary">
                  {prefillNotice}
                </p>
              ) : null}
              <FormError message={formError} />

              <div className="space-y-2">
                <Label htmlFor="upscale-reference-upload">
                  待修复图片 <span className="text-destructive">*</span>
                </Label>
                <ReferenceAssetPicker
                  workspaceId={workspace.id}
                  value={referenceAsset?.id ?? null}
                  onChange={(asset) => {
                    setReferenceAsset(asset);
                    setFormError(null);
                  }}
                  disabled={createJob.isPending || isReal}
                />
              </div>

              <div className="space-y-2">
                <Label id="upscale-factor-label">放大倍数</Label>
                <div role="group" aria-labelledby="upscale-factor-label" className="flex flex-wrap gap-2">
                  {UPSCALE_FACTORS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={factor === option}
                      onClick={() => setFactor(option)}
                      disabled={createJob.isPending || isReal}
                      className={cn(
                        'h-11 min-w-[112px] rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 md:h-10',
                        factor === option
                          ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                          : 'border-border bg-card text-foreground hover:border-primary/40',
                      )}
                    >
                      {option}× · {upscaleCost(option)} 点
                    </button>
                  ))}
                  {targetSize ? (
                    <span className="self-center text-xs text-muted-foreground">
                      原图 {referenceAsset?.width}×{referenceAsset?.height} → 输出约 {targetSize.width}×{targetSize.height}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="upscale-sharpen">锐化强度</Label>
                  <span className="text-xs font-medium tabular-nums text-foreground">{sharpen.toFixed(2)}</span>
                </div>
                <input
                  id="upscale-sharpen"
                  type="range"
                  min={UPSCALE_SHARPEN_MIN}
                  max={UPSCALE_SHARPEN_MAX}
                  step={UPSCALE_SHARPEN_STEP}
                  value={sharpen}
                  onChange={(event) => setSharpen(clampSharpen(Number(event.target.value)))}
                  className="h-2 w-full cursor-pointer accent-[hsl(var(--primary))]"
                />
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>{UPSCALE_SHARPEN_MIN.toFixed(0)}（只放大不锐化）</span>
                  <span>{UPSCALE_SHARPEN_MAX.toFixed(2)}（强锐化，边缘更明显）</span>
                </div>
              </div>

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
                  icon={Wand2}
                  title="还没有生成任务"
                  description={`选择待修复图片并设置放大倍数与锐化强度后点击“开始生成”，任务进度与修复结果会显示在这里；完成后可预览、下载、保存到素材/作品或重新生成。当前参数：${factor}× 放大 · ${sharpen > 0 ? `锐化 ${sharpen.toFixed(2)}` : '不锐化'}。`}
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
          form="upscale-generation-form"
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
