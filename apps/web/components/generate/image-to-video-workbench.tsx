'use client';

import {
  IMAGE_TO_VIDEO_COST_PER_SECOND,
  IMAGE_TO_VIDEO_TOOL_KEY,
  VIDEO_ASPECT_RATIOS,
  VIDEO_ASPECT_RATIO_VALUES,
  VIDEO_CAPTION_MAX_LENGTH,
  VIDEO_DEFAULT_DURATION_SECONDS,
  VIDEO_DURATION_OPTIONS,
  VIDEO_MOTION_DEFAULT,
  VIDEO_MOTION_MAX,
  VIDEO_MOTION_MIN,
  VIDEO_PROMPT_MAX_LENGTH,
  VIDEO_STYLES,
  VIDEO_STYLE_VALUES,
  imageToVideoCost,
  imageToVideoInputSchema,
  videoAspectRatioLabel,
  videoStyleLabel,
  type AssetDto,
  type JobDetailDto,
  type JobDto,
  type VideoAspectRatio,
  type VideoDurationSeconds,
  type VideoStyle,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Film, FlaskConical, Play, ShieldAlert, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import { JobResultPanel } from '@/components/generate/job-result-panel';
import { ReferenceAssetPicker } from '@/components/generate/reference-asset-picker';
import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState, FormError } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch, errorMessage } from '@/lib/api';
import { formatCredits } from '@/lib/format';
import { useDebouncedValue } from '@/lib/hooks';
import { scrollToBlock } from '@/lib/motion';
import { useCreateJob, useJobEstimate } from '@/lib/queries';
import { cn } from '@/lib/utils';

function clampMotion(raw: number): number {
  if (!Number.isFinite(raw)) {
    return VIDEO_MOTION_DEFAULT;
  }
  const clamped = Math.min(VIDEO_MOTION_MAX, Math.max(VIDEO_MOTION_MIN, raw));
  return Math.round(clamped * 100) / 100;
}

/**
 * 图生视频工作台（Mock 演示全流程）：
 * - 参考图（上传新图进入素材库后自动选中，或从素材库最近的图片中选择）+ 画面描述、可选字幕、运动幅度、风格、比例与时长（按秒计价）
 * - 参考图必须属于当前工作空间且为图片素材；提交前实时显示服务端预估消耗
 * - 右侧/下方为任务进度与结果面板（轮询、视频预览、下载、保存到素材/作品、复制提示词、重新生成、失败重试）
 */
export function ImageToVideoWorkbench() {
  const { workspace, me } = useWorkspace();
  const isReal = me.meta.engineMode === 'real';

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const createJob = useCreateJob(workspace.id);
  const [referenceAsset, setReferenceAsset] = useState<AssetDto | null>(null);
  const [prompt, setPrompt] = useState('');
  const [caption, setCaption] = useState('');
  const [motion, setMotion] = useState<number>(VIDEO_MOTION_DEFAULT);
  const [style, setStyle] = useState<VideoStyle>('product');
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [durationSeconds, setDurationSeconds] = useState<VideoDurationSeconds>(VIDEO_DEFAULT_DURATION_SECONDS);
  const [formError, setFormError] = useState<string | null>(null);
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const clientRequestIdRef = useRef<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // 切换工作空间时重置表单与当前任务
  useEffect(() => {
    setReferenceAsset(null);
    setPrompt('');
    setCaption('');
    setMotion(VIDEO_MOTION_DEFAULT);
    setStyle('product');
    setAspectRatio('16:9');
    setDurationSeconds(VIDEO_DEFAULT_DURATION_SECONDS);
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
        if (cancelled || job.workspaceId !== workspace.id || job.toolKey !== IMAGE_TO_VIDEO_TOOL_KEY) {
          return;
        }
        const input = (job.input ?? null) as {
          assetId?: unknown;
          prompt?: unknown;
          caption?: unknown;
          motion?: unknown;
          style?: unknown;
          aspectRatio?: unknown;
          durationSeconds?: unknown;
        } | null;
        if (!input || typeof input.prompt !== 'string') {
          return;
        }
        setPrompt(input.prompt);
        setCaption(typeof input.caption === 'string' ? input.caption : '');
        if (typeof input.motion === 'number') {
          setMotion(clampMotion(input.motion));
        }
        if (typeof input.style === 'string' && (VIDEO_STYLE_VALUES as readonly string[]).includes(input.style)) {
          setStyle(input.style as VideoStyle);
        }
        if (typeof input.aspectRatio === 'string' && (VIDEO_ASPECT_RATIO_VALUES as readonly string[]).includes(input.aspectRatio)) {
          setAspectRatio(input.aspectRatio as VideoAspectRatio);
        }
        if (typeof input.durationSeconds === 'number' && (VIDEO_DURATION_OPTIONS as readonly number[]).includes(input.durationSeconds)) {
          setDurationSeconds(input.durationSeconds as VideoDurationSeconds);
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
              notice = '已载入参数，但原参考图已不可用，请重新选择参考图。';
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

  const debouncedPrompt = useDebouncedValue(prompt, 350);
  const debouncedCaption = useDebouncedValue(caption, 350);

  const makeInput = useCallback(
    (assetId: string, promptValue: string, captionValue: string): Record<string, unknown> => {
      const base: Record<string, unknown> = { assetId };
      base.prompt = promptValue;
      const captionTrimmed = captionValue.trim();
      if (captionTrimmed) {
        base.caption = captionTrimmed;
      }
      base.motion = motion;
      base.style = style;
      base.aspectRatio = aspectRatio;
      base.durationSeconds = durationSeconds;
      return base;
    },
    [aspectRatio, durationSeconds, motion, style],
  );

  const currentInput = useMemo(
    () => makeInput(referenceAsset?.id ?? '', prompt, caption),
    [caption, makeInput, prompt, referenceAsset],
  );
  const estimateInput = useMemo(
    () => makeInput(referenceAsset?.id ?? '', debouncedPrompt, debouncedCaption),
    [debouncedCaption, debouncedPrompt, makeInput, referenceAsset],
  );
  const estimateValid = imageToVideoInputSchema.safeParse(estimateInput).success;
  const estimate = useJobEstimate(workspace.id, IMAGE_TO_VIDEO_TOOL_KEY, estimateInput, !isReal && estimateValid);

  const promptLength = Array.from(prompt.trim()).length;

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
    const parsed = imageToVideoInputSchema.safeParse(currentInput);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查输入内容');
      return;
    }
    setFormError(null);
    // 同一次提交在失败后重试时复用同一 clientRequestId，服务端幂等保证不重复扣费
    const clientRequestId = clientRequestIdRef.current ?? crypto.randomUUID();
    clientRequestIdRef.current = clientRequestId;
    try {
      const job = await createJob.mutateAsync({ toolKey: IMAGE_TO_VIDEO_TOOL_KEY, input: parsed.data, clientRequestId });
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
              <span className="text-muted-foreground">（{durationSeconds} 秒 × {IMAGE_TO_VIDEO_COST_PER_SECOND} 点/秒）</span>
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
        <span>选择参考图并填写画面描述后显示预计消耗。</span>
      )}
    </div>
  );

  return (
    <div className="space-y-4 md:space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">图生视频</h1>
          <Badge variant="success">可用（模拟演示）</Badge>
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          选择或上传参考图，填写画面描述并调整运动幅度、风格、比例与时长，提交后由后台 Worker 合成演示视频并展示进度与结果。
        </p>
      </header>

      {isReal ? (
        <div className="flex items-start gap-3 rounded-2xl border border-destructive/25 bg-destructive-soft px-4 py-3.5 text-sm text-destructive">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">真实视频生成供应商尚未配置：</span>
            当前为真实模式（PROVIDER_MODE=real），提交与预估都会被服务端拒绝（PROVIDER_NOT_CONFIGURED），不会创建任务或扣费。请切换为模拟模式或等待管理员完成供应商接入。
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3.5 text-sm text-warning">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">当前为模拟演示（Mock）：</span>
            图生视频结果由本地程序合成：以参考图为底图，叠加风格色调与镜头缩放/平移运动（运动幅度越高，推近与平移幅度越大），并叠加画面描述文字排版示意与可选字幕条，带“演示结果 · MOCK · 非真实 AI 生成”水印与视频元数据，
            <strong>不是真实 AI 视频，不解析画面语义</strong>，也不会调用任何外部 AI 服务。参考图必须属于当前工作空间且为图片素材。任务消耗的额度为可配置的占位价格（{IMAGE_TO_VIDEO_COST_PER_SECOND} 点/秒），不构成定价承诺。
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-6">
        <Card>
          <CardHeader>
            <CardTitle>创作参数</CardTitle>
            <CardDescription>参考图会按所选比例裁剪并做镜头运动；画面描述作为分镜文字排版示意叠加在画面上。</CardDescription>
          </CardHeader>
          <CardContent>
            <form id="image-video-generation-form" onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
              {prefillNotice ? (
                <p role="status" className="rounded-lg border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs leading-relaxed text-primary">
                  {prefillNotice}
                </p>
              ) : null}
              <FormError message={formError} />

              <div className="space-y-2">
                <Label htmlFor="i2v-reference-upload">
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

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="i2v-prompt">
                    画面描述 <span className="text-destructive">*</span>
                  </Label>
                  <span className="text-xs text-muted-foreground">
                    {promptLength}/{VIDEO_PROMPT_MAX_LENGTH}
                  </span>
                </div>
                <Textarea
                  id="i2v-prompt"
                  value={prompt}
                  onChange={(event) => {
                    setPrompt(event.target.value);
                    setFormError(null);
                  }}
                  rows={4}
                  maxLength={VIDEO_PROMPT_MAX_LENGTH}
                  placeholder="例如：让海报中的产品缓慢推近，突出春季新品主视觉与限时优惠信息"
                  aria-invalid={formError ? true : undefined}
                />
                <p className="text-[11px] text-muted-foreground">最多 300 字；演示视频最多 3 个镜头（普通长描述通常为 1–2 个镜头）。</p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="i2v-caption">画面字幕（可选）</Label>
                  <span className="text-xs text-muted-foreground">{Array.from(caption).length}/{VIDEO_CAPTION_MAX_LENGTH}</span>
                </div>
                <Input
                  id="i2v-caption"
                  value={caption}
                  onChange={(event) => setCaption(event.target.value)}
                  maxLength={VIDEO_CAPTION_MAX_LENGTH}
                  placeholder="例如：限时优惠进行中"
                  autoComplete="off"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="i2v-motion">运动幅度</Label>
                  <span className="text-xs font-medium tabular-nums text-foreground">{motion.toFixed(2)}</span>
                </div>
                <input
                  id="i2v-motion"
                  type="range"
                  min={VIDEO_MOTION_MIN}
                  max={VIDEO_MOTION_MAX}
                  step={0.05}
                  value={motion}
                  onChange={(event) => setMotion(clampMotion(Number(event.target.value)))}
                  className="h-2 w-full cursor-pointer accent-[hsl(var(--primary))]"
                />
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>低 {VIDEO_MOTION_MIN.toFixed(1)}（轻微推近）</span>
                  <span>高 {VIDEO_MOTION_MAX.toFixed(2)}（大幅推近平移）</span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="i2v-style">视频风格</Label>
                  <Select
                    id="i2v-style"
                    value={style}
                    onChange={(event) => setStyle(event.target.value as VideoStyle)}
                    wrapperClassName="w-full"
                  >
                    {VIDEO_STYLES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="i2v-aspect">画面比例</Label>
                  <Select
                    id="i2v-aspect"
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
              </div>

              <div className="space-y-2">
                <Label id="i2v-duration-label">视频时长</Label>
                <div role="group" aria-labelledby="i2v-duration-label" className="flex flex-wrap gap-2">
                  {VIDEO_DURATION_OPTIONS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={durationSeconds === option}
                      onClick={() => setDurationSeconds(option)}
                      disabled={createJob.isPending || isReal}
                      className={cn(
                        'h-11 min-w-[108px] rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 md:h-10',
                        durationSeconds === option
                          ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                          : 'border-border bg-card text-foreground hover:border-primary/40',
                      )}
                    >
                      {option} 秒 · {imageToVideoCost(option)} 点
                    </button>
                  ))}
                  <span className="self-center text-xs text-muted-foreground">
                    当前风格：{videoStyleLabel(style)} · {videoAspectRatioLabel(aspectRatio).split('（')[0]}
                  </span>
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
                  icon={Film}
                  title="还没有生成任务"
                  description={`选择参考图、填写画面描述，并调整运动幅度与时长后点击“开始生成”，任务进度与演示视频会显示在这里；完成后可预览、下载、保存到素材/作品或重新生成。当前参数：${videoStyleLabel(style)} · ${videoAspectRatioLabel(aspectRatio).split('（')[0]} · ${durationSeconds} 秒 · 运动幅度 ${motion.toFixed(2)}。`}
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
          form="image-video-generation-form"
          size="lg"
          className="h-12 w-full"
          loading={createJob.isPending}
          disabled={submitDisabled}
        >
          {!createJob.isPending ? <Play className="h-4 w-4" aria-hidden="true" /> : null}
          {createJob.isPending ? '正在提交…' : '开始生成'}
        </Button>
      </div>
    </div>
  );
}
