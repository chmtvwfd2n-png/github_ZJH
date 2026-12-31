'use client';

import {
  IMAGE_ASPECT_RATIOS,
  IMAGE_ASPECT_RATIO_VALUES,
  IMAGE_COUNT_OPTIONS,
  IMAGE_NEGATIVE_PROMPT_MAX_LENGTH,
  IMAGE_PROMPT_MAX_LENGTH,
  IMAGE_STYLES,
  IMAGE_STYLE_VALUES,
  IMAGE_STRENGTH_DEFAULT,
  IMAGE_STRENGTH_MAX,
  IMAGE_STRENGTH_MIN,
  IMAGE_TOOL_KEYS,
  getToolDefinition,
  imageStyleLabel,
  imageToImageInputSchema,
  textToImageInputSchema,
  type AssetDto,
  type ImageAspectRatio,
  type ImageStyle,
  type JobDetailDto,
  type JobDto,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { FlaskConical, ShieldAlert, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import { JobResultPanel } from '@/components/generate/job-result-panel';
import { ReferenceAssetPicker } from '@/components/generate/reference-asset-picker';
import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState, FormError } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch, errorMessage } from '@/lib/api';
import { formatCredits } from '@/lib/format';
import { useDebouncedValue } from '@/lib/hooks';
import { clampStrength } from '@/lib/image-generation';
import { scrollToBlock } from '@/lib/motion';
import { useCreateJob, useJobEstimate } from '@/lib/queries';
import { cn } from '@/lib/utils';

/**
 * 文生图 / 图生图 工作台（Mock 演示全流程）：
 * - 表单（提示词、负向提示词、比例/强度、风格、数量或参考图），提交前实时显示服务端预估消耗
 * - 提交中禁用按钮防止重复提交；同一次提交在网络异常后重试时复用同一 clientRequestId（不重复扣费）
 * - 右侧/下方为任务进度与结果面板（轮询、预览、下载、保存到素材/作品、复制提示词、重新生成、失败重试）
 */
export function ImageGenerationWorkbench({ toolKey }: { toolKey: string }) {
  const { workspace, me } = useWorkspace();
  const isReal = me.meta.engineMode === 'real';
  const isTextToImage = toolKey === IMAGE_TOOL_KEYS.TEXT_TO_IMAGE;
  const toolDef = getToolDefinition(toolKey);
  const schema = isTextToImage ? textToImageInputSchema : imageToImageInputSchema;

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const createJob = useCreateJob(workspace.id);
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>('1:1');
  const [style, setStyle] = useState<ImageStyle>('poster');
  const [count, setCount] = useState<number>(1);
  const [strength, setStrength] = useState<number>(IMAGE_STRENGTH_DEFAULT);
  const [referenceAsset, setReferenceAsset] = useState<AssetDto | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const clientRequestIdRef = useRef<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // 切换工作空间时重置表单与当前任务
  useEffect(() => {
    setPrompt('');
    setNegativePrompt('');
    setAspectRatio('1:1');
    setStyle('poster');
    setCount(1);
    setStrength(IMAGE_STRENGTH_DEFAULT);
    setReferenceAsset(null);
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
        if (cancelled || job.workspaceId !== workspace.id) {
          return;
        }
        if (job.toolKey !== toolKey) {
          const route =
            job.toolKey === IMAGE_TOOL_KEYS.TEXT_TO_IMAGE
              ? '/app/text-to-image'
              : job.toolKey === IMAGE_TOOL_KEYS.IMAGE_TO_IMAGE
                ? '/app/image-to-image'
                : null;
          if (route) {
            window.location.replace(`${route}?fromJob=${encodeURIComponent(fromJob)}`);
          }
          return;
        }
        const input = (job.input ?? null) as {
          prompt?: unknown;
          negativePrompt?: unknown;
          aspectRatio?: unknown;
          style?: unknown;
          count?: unknown;
          strength?: unknown;
          assetId?: unknown;
        } | null;
        if (!input || typeof input.prompt !== 'string') {
          return;
        }
        setPrompt(input.prompt);
        setNegativePrompt(typeof input.negativePrompt === 'string' ? input.negativePrompt : '');
        if (typeof input.style === 'string' && (IMAGE_STYLE_VALUES as readonly string[]).includes(input.style)) {
          setStyle(input.style as ImageStyle);
        }
        let notice = '已载入来源作品/任务的参数，可直接调整后重新生成。';
        if (isTextToImage) {
          if (typeof input.aspectRatio === 'string' && (IMAGE_ASPECT_RATIO_VALUES as readonly string[]).includes(input.aspectRatio)) {
            setAspectRatio(input.aspectRatio as ImageAspectRatio);
          }
          if (typeof input.count === 'number' && input.count >= 1 && input.count <= IMAGE_COUNT_OPTIONS.length) {
            setCount(input.count);
          }
        } else {
          if (typeof input.strength === 'number') {
            setStrength(clampStrength(input.strength));
          }
          if (typeof input.assetId === 'string') {
            try {
              const asset = await apiFetch<AssetDto>(`/assets/${input.assetId}`);
              if (!cancelled) {
                setReferenceAsset(asset);
              }
            } catch {
              if (!cancelled) {
                setReferenceAsset(null);
                notice = '已载入参数，但原参考图已不可用，请重新选择参考图。';
              }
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
  }, [workspace.id, toolKey, isTextToImage]);

  const debouncedPrompt = useDebouncedValue(prompt, 350);
  const debouncedNegative = useDebouncedValue(negativePrompt, 350);

  const makeInput = useCallback(
    (promptValue: string, negativeValue: string): Record<string, unknown> => {
      const base: Record<string, unknown> = { prompt: promptValue };
      const negative = negativeValue.trim();
      if (negative) {
        base.negativePrompt = negative;
      }
      base.style = style;
      if (isTextToImage) {
        base.aspectRatio = aspectRatio;
        base.count = count;
      } else {
        base.assetId = referenceAsset?.id ?? '';
        base.strength = strength;
      }
      return base;
    },
    [aspectRatio, count, isTextToImage, referenceAsset, strength, style],
  );

  const currentInput = useMemo(() => makeInput(prompt, negativePrompt), [makeInput, negativePrompt, prompt]);
  const estimateInput = useMemo(() => makeInput(debouncedPrompt, debouncedNegative), [debouncedNegative, debouncedPrompt, makeInput]);
  const estimateValid = schema.safeParse(estimateInput).success;
  const estimate = useJobEstimate(workspace.id, toolKey, estimateInput, !isReal && estimateValid);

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
    const parsed = schema.safeParse(currentInput);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setFormError(null);
    // 同一次提交在失败后重试时复用同一 clientRequestId，服务端幂等保证不重复扣费
    const clientRequestId = clientRequestIdRef.current ?? crypto.randomUUID();
    clientRequestIdRef.current = clientRequestId;
    try {
      const job = await createJob.mutateAsync({ toolKey, input: parsed.data, clientRequestId });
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
  const promptLength = Array.from(prompt).length;
  const negativeLength = Array.from(negativePrompt).length;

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
        <span>填写完整参数后显示预计消耗。</span>
      )}
    </div>
  );

  return (
    <div className="space-y-4 md:space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">{toolDef?.name ?? (isTextToImage ? '文生图' : '图生图')}</h1>
          <Badge variant="success">可用（模拟演示）</Badge>
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {isTextToImage
            ? '输入提示词，选择画面比例、风格与生成数量，提交后由后台 Worker 处理并展示进度与结果。'
            : '选择或上传参考图，输入提示词并调整重绘强度与风格，提交后由后台 Worker 处理并展示进度与结果。'}
        </p>
      </header>

      {isReal ? (
        <div className="flex items-start gap-3 rounded-2xl border border-destructive/25 bg-destructive-soft px-4 py-3.5 text-sm text-destructive">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">真实图片生成供应商尚未配置：</span>
            当前为真实模式（PROVIDER_MODE=real），提交与预估都会被服务端拒绝（PROVIDER_NOT_CONFIGURED），不会创建任务或扣费。请切换为模拟模式或等待管理员完成供应商接入。
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3.5 text-sm text-warning">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">当前为模拟演示（Mock）：</span>
            {isTextToImage ? '文生图' : '图生图'}结果由本地程序合成的演示图片，带“演示生成 · MOCK · 非真实 AI 生成”水印与文件元数据，不代表真实 AI 生成效果，也不会调用任何外部 AI 服务。任务消耗的额度为可配置的占位价格，不构成定价承诺。
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-6">
        <Card>
          <CardHeader>
            <CardTitle>创作参数</CardTitle>
            <CardDescription>
              {isTextToImage ? '提示词越具体，演示图片的排版内容越贴近你的描述（最多生成 4 张）。' : '参考图会先上传到素材库；重绘强度越高，结果越偏离参考图。'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form id="image-generation-form" onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
              {prefillNotice ? (
                <p role="status" className="rounded-lg border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs leading-relaxed text-primary">
                  {prefillNotice}
                </p>
              ) : null}
              <FormError message={formError} />

              {isTextToImage ? null : (
                <div className="space-y-2">
                  <Label htmlFor="reference-asset-upload">
                    参考图 <span className="text-destructive">*</span>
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
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor={`${toolKey}-prompt`}>
                    提示词 <span className="text-destructive">*</span>
                  </Label>
                  <span className="text-xs text-muted-foreground">
                    {promptLength}/{IMAGE_PROMPT_MAX_LENGTH}
                  </span>
                </div>
                <Textarea
                  id={`${toolKey}-prompt`}
                  value={prompt}
                  onChange={(event) => {
                    setPrompt(event.target.value);
                    setFormError(null);
                  }}
                  rows={4}
                  maxLength={IMAGE_PROMPT_MAX_LENGTH}
                  placeholder={
                    isTextToImage
                      ? '例如：春季新品上市海报，清新紫色调，突出限时优惠，适合朋友圈与小红书投放'
                      : '例如：把参考图换成国潮红金风格，突出中秋团圆与礼盒质感'
                  }
                  aria-invalid={formError ? true : undefined}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor={`${toolKey}-negative`}>负向提示词（可选）</Label>
                  <span className="text-xs text-muted-foreground">
                    {negativeLength}/{IMAGE_NEGATIVE_PROMPT_MAX_LENGTH}
                  </span>
                </div>
                <Textarea
                  id={`${toolKey}-negative`}
                  value={negativePrompt}
                  onChange={(event) => setNegativePrompt(event.target.value)}
                  rows={2}
                  maxLength={IMAGE_NEGATIVE_PROMPT_MAX_LENGTH}
                  placeholder="不希望出现的元素，例如：模糊、水印、文字变形"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {isTextToImage ? (
                  <div className="space-y-2">
                    <Label htmlFor="aspect-ratio">画面比例</Label>
                    <Select
                      id="aspect-ratio"
                      value={aspectRatio}
                      onChange={(event) => setAspectRatio(event.target.value as ImageAspectRatio)}
                      wrapperClassName="w-full"
                    >
                      {IMAGE_ASPECT_RATIOS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                ) : (
                  <div className="space-y-2 sm:col-span-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="strength">重绘强度</Label>
                      <span className="text-xs font-medium tabular-nums text-foreground">{strength.toFixed(2)}</span>
                    </div>
                    <input
                      id="strength"
                      type="range"
                      min={IMAGE_STRENGTH_MIN}
                      max={IMAGE_STRENGTH_MAX}
                      step={0.05}
                      value={strength}
                      onChange={(event) => setStrength(clampStrength(Number(event.target.value)))}
                      className="h-2 w-full cursor-pointer accent-[hsl(var(--primary))]"
                    />
                    <div className="flex justify-between text-[11px] text-muted-foreground">
                      <span>低 {IMAGE_STRENGTH_MIN}（更接近参考图）</span>
                      <span>高 {IMAGE_STRENGTH_MAX}（更偏离参考图）</span>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="image-style">风格</Label>
                  <Select
                    id="image-style"
                    value={style}
                    onChange={(event) => setStyle(event.target.value as ImageStyle)}
                    wrapperClassName="w-full"
                  >
                    {IMAGE_STYLES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </div>

                {isTextToImage ? (
                  <div className="space-y-2 sm:col-span-2">
                    <Label id="count-label">生成数量</Label>
                    <div role="group" aria-labelledby="count-label" className="flex flex-wrap gap-2">
                      {IMAGE_COUNT_OPTIONS.map((option) => (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={count === option}
                          onClick={() => setCount(option)}
                          className={cn(
                            'h-11 min-w-[72px] rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10',
                            count === option
                              ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                              : 'border-border bg-card text-foreground hover:border-primary/40',
                          )}
                        >
                          {option} 张
                        </button>
                      ))}
                      <span className="self-center text-xs text-muted-foreground">
                        当前风格：{imageStyleLabel(style)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-end pb-1 sm:col-span-2">
                    <p className="text-xs text-muted-foreground">当前风格：{imageStyleLabel(style)} · 图生图每次生成 1 张</p>
                  </div>
                )}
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
                  icon={Sparkles}
                  title="还没有生成任务"
                  description="填写表单并点击“开始生成”，任务进度与结果会显示在这里；完成后可预览、下载、保存到素材/作品或重新生成。"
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
          form="image-generation-form"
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
