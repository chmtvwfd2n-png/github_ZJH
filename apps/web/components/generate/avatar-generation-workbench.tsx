'use client';

import {
  AVATAR_ASPECT_RATIOS,
  AVATAR_ASPECT_RATIO_VALUES,
  AVATAR_CONSENT_CLAUSES,
  AVATAR_CONSENT_VERSION,
  AVATAR_ROLES,
  AVATAR_ROLE_VALUES,
  AVATAR_SCRIPT_MAX_LENGTH,
  AVATAR_SPEED_DEFAULT,
  AVATAR_SPEED_MAX,
  AVATAR_SPEED_MIN,
  AVATAR_SPEED_STEP,
  AVATAR_TOOL_KEY,
  AVATAR_VOICES,
  AVATAR_VOICE_VALUES,
  avatarAspectRatioLabel,
  avatarDurationSeconds,
  avatarInputSchema,
  avatarScriptLength,
  getAvatarRole,
  getAvatarVoice,
  type AvatarAspectRatio,
  type AvatarRoleId,
  type AvatarVoiceId,
  type JobDetailDto,
  type JobDto,
} from '@mfaa/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Play, ShieldAlert, ShieldCheck, Sparkles, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import { JobResultPanel } from '@/components/generate/job-result-panel';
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
import { scrollToBlock } from '@/lib/motion';
import { useCreateJob, useJobEstimate } from '@/lib/queries';
import { cn } from '@/lib/utils';

function clampAvatarSpeed(raw: number): number {
  if (!Number.isFinite(raw)) {
    return AVATAR_SPEED_DEFAULT;
  }
  const clamped = Math.min(AVATAR_SPEED_MAX, Math.max(AVATAR_SPEED_MIN, raw));
  return Math.round(clamped * 10) / 10;
}

/**
 * 数字人口播工作台（Mock 演示全流程）：
 * - 预设演示形象 / 演示音色、口播文案、语速、画面比例与必填授权确认
 * - 提交前实时显示服务端预估消耗（按文案长度计价）与演示视频时长估算
 * - 提交时把授权确认声明（版本、原文哈希）写入只追加的 ConsentRecord；网络异常重试复用同一 clientRequestId
 * - 右侧/下方为任务进度与结果面板（轮询、视频预览、下载、保存到素材/作品、复制口播文案、重新生成、失败重试）
 */
export function AvatarGenerationWorkbench() {
  const { workspace, me } = useWorkspace();
  const isReal = me.meta.engineMode === 'real';

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const createJob = useCreateJob(workspace.id);
  const [roleId, setRoleId] = useState<AvatarRoleId>(AVATAR_ROLE_VALUES[0]);
  const [voiceId, setVoiceId] = useState<AvatarVoiceId>(AVATAR_VOICE_VALUES[0]);
  const [script, setScript] = useState('');
  const [speed, setSpeed] = useState<number>(AVATAR_SPEED_DEFAULT);
  const [aspectRatio, setAspectRatio] = useState<AvatarAspectRatio>('9:16');
  const [consent, setConsent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const clientRequestIdRef = useRef<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const consentRef = useRef<HTMLInputElement | null>(null);

  // 切换工作空间时重置表单与当前任务
  useEffect(() => {
    setRoleId(AVATAR_ROLE_VALUES[0]);
    setVoiceId(AVATAR_VOICE_VALUES[0]);
    setScript('');
    setSpeed(AVATAR_SPEED_DEFAULT);
    setAspectRatio('9:16');
    setConsent(false);
    setFormError(null);
    setPrefillNotice(null);
    setActiveJobId(null);
    clientRequestIdRef.current = null;
  }, [workspace.id]);

  // “再次创作”：从 ?fromJob=<任务ID> 读取原始输入并预填表单（仅当前工作空间成员可读取）；授权确认需重新勾选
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
        if (cancelled || job.workspaceId !== workspace.id || job.toolKey !== AVATAR_TOOL_KEY) {
          return;
        }
        const input = (job.input ?? null) as {
          roleId?: unknown;
          voiceId?: unknown;
          script?: unknown;
          speed?: unknown;
          aspectRatio?: unknown;
        } | null;
        if (!input || typeof input.script !== 'string') {
          return;
        }
        if (typeof input.roleId === 'string' && (AVATAR_ROLE_VALUES as readonly string[]).includes(input.roleId)) {
          setRoleId(input.roleId as AvatarRoleId);
        }
        if (typeof input.voiceId === 'string' && (AVATAR_VOICE_VALUES as readonly string[]).includes(input.voiceId)) {
          setVoiceId(input.voiceId as AvatarVoiceId);
        }
        setScript(input.script);
        if (typeof input.speed === 'number') {
          setSpeed(clampAvatarSpeed(input.speed));
        }
        if (typeof input.aspectRatio === 'string' && (AVATAR_ASPECT_RATIO_VALUES as readonly string[]).includes(input.aspectRatio)) {
          setAspectRatio(input.aspectRatio as AvatarAspectRatio);
        }
        // 授权确认必须由用户重新阅读并勾选，不随预填自动勾选
        setConsent(false);
        setFormError(null);
        setPrefillNotice('已载入来源作品/任务的参数，可直接调整后重新生成；授权确认需要你重新阅读并勾选。');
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

  const debouncedScript = useDebouncedValue(script, 350);

  const buildInput = useCallback(
    (scriptValue: string, consentValue: boolean): Record<string, unknown> => ({
      roleId,
      voiceId,
      script: scriptValue,
      speed,
      aspectRatio,
      consentConfirmed: consentValue,
    }),
    [aspectRatio, roleId, speed, voiceId],
  );

  const currentInput = useMemo(() => buildInput(script, consent), [buildInput, consent, script]);
  // 预估计价只读、不创建任务也不写授权记录，因此用于预估的输入始终视为已确认，便于在勾选前展示价格
  const estimateInput = useMemo(() => buildInput(debouncedScript, true), [buildInput, debouncedScript]);
  const estimateValid = avatarInputSchema.safeParse(estimateInput).success;
  const estimate = useJobEstimate(workspace.id, AVATAR_TOOL_KEY, estimateInput, !isReal && estimateValid);

  const scriptLength = avatarScriptLength(script);
  const estimatedSeconds = avatarDurationSeconds(script, speed);
  const selectedRole = getAvatarRole(roleId);
  const selectedVoice = getAvatarVoice(voiceId);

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
    const parsed = avatarInputSchema.safeParse(currentInput);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setFormError(issue?.message ?? '请检查输入内容');
      if (issue?.path[0] === 'consentConfirmed') {
        consentRef.current?.focus();
      }
      return;
    }
    setFormError(null);
    // 同一次提交在失败后重试时复用同一 clientRequestId，服务端幂等保证不重复扣费、不重复写授权记录
    const clientRequestId = clientRequestIdRef.current ?? crypto.randomUUID();
    clientRequestIdRef.current = clientRequestId;
    try {
      const job = await createJob.mutateAsync({ toolKey: AVATAR_TOOL_KEY, input: parsed.data, clientRequestId });
      clientRequestIdRef.current = null;
      setActiveJobId(job.id);
      toast({
        title: '任务已提交',
        description: `已扣除 ${formatCredits(job.costCredits)} 点额度，授权确认已记录，正在等待 Worker 处理（模拟任务）`,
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
      // 重新生成使用原任务的原始输入（含授权确认）；服务端会为新任务写入一条新的授权确认记录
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
              <span className="text-muted-foreground">（按文案 {scriptLength} 字，每 100 字 15 点）</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>演示视频约 {estimatedSeconds} 秒</span>
          </span>
          <span className="block">
            当前可用 {formatCredits(estimateData.availableCredits)} 点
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
        <span>填写口播文案并勾选授权确认后显示预计消耗。</span>
      )}
    </div>
  );

  return (
    <div className="space-y-4 md:space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">数字人</h1>
          <Badge variant="success">可用（模拟演示）</Badge>
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          选择预设演示形象与演示音色，输入口播文案与语速，确认授权后提交，由后台 Worker 合成口播演示视频并展示进度与结果。
        </p>
      </header>

      {isReal ? (
        <div className="flex items-start gap-3 rounded-2xl border border-destructive/25 bg-destructive-soft px-4 py-3.5 text-sm text-destructive">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">真实数字人供应商尚未配置：</span>
            当前为真实模式（PROVIDER_MODE=real），提交与预估都会被服务端拒绝（PROVIDER_NOT_CONFIGURED），不会创建任务、扣费或写入授权记录。请切换为模拟模式或等待管理员完成供应商接入。
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3.5 text-sm text-warning">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <span className="font-medium">当前为模拟演示（Mock）：</span>
            仅使用平台预设演示形象与演示音色，不开放上传真人肖像或声音克隆。结果是本地程序合成的示例视频（字幕排版示意 + 模拟波形条），带“演示结果 · MOCK · 非真实数字人”水印与视频元数据，
            <strong>不包含真实口播语音与真实数字人口型</strong>，不代表真实 AI 生成效果，也不会调用任何外部 AI 服务。任务消耗的额度为可配置的占位价格，不构成定价承诺。
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-6">
        <Card>
          <CardHeader>
            <CardTitle>创作参数</CardTitle>
            <CardDescription>选择演示形象与音色，填写口播文案，调整语速与画面比例；提交前需勾选授权确认。</CardDescription>
          </CardHeader>
          <CardContent>
            <form id="avatar-generation-form" onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
              {prefillNotice ? (
                <p role="status" className="rounded-lg border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs leading-relaxed text-primary">
                  {prefillNotice}
                </p>
              ) : null}
              <FormError message={formError} />

              <div className="space-y-2">
                <Label id="avatar-role-label">
                  演示形象 <span className="text-destructive">*</span>
                </Label>
                <div role="group" aria-labelledby="avatar-role-label" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {AVATAR_ROLES.map((role) => {
                    const selected = roleId === role.id;
                    return (
                      <button
                        key={role.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setRoleId(role.id);
                          setFormError(null);
                        }}
                        disabled={createJob.isPending || isReal}
                        className={cn(
                          'flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                          selected
                            ? 'border-primary bg-primary/[0.06] ring-2 ring-primary/25'
                            : 'border-border bg-card hover:border-primary/40',
                        )}
                      >
                        <span
                          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white shadow-sm"
                          style={{ backgroundImage: `linear-gradient(135deg, ${role.colors.from}, ${role.colors.to})` }}
                          aria-hidden="true"
                        >
                          <UserRound className="h-5 w-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-foreground">{role.name}</span>
                            <span className="text-[11px] text-muted-foreground">{role.title}</span>
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{role.description}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted-foreground">以上均为平台原创预设演示形象，不对应任何真实人物。</p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="avatar-voice">演示音色</Label>
                  <Select
                    id="avatar-voice"
                    value={voiceId}
                    onChange={(event) => setVoiceId(event.target.value as AvatarVoiceId)}
                    wrapperClassName="w-full"
                  >
                    {AVATAR_VOICES.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.name} · {voice.description}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="avatar-aspect">画面比例</Label>
                  <Select
                    id="avatar-aspect"
                    value={aspectRatio}
                    onChange={(event) => setAspectRatio(event.target.value as AvatarAspectRatio)}
                    wrapperClassName="w-full"
                  >
                    {AVATAR_ASPECT_RATIOS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="avatar-script">
                    口播文案 <span className="text-destructive">*</span>
                  </Label>
                  <span className="text-xs text-muted-foreground">
                    {scriptLength}/{AVATAR_SCRIPT_MAX_LENGTH}
                  </span>
                </div>
                <Textarea
                  id="avatar-script"
                  value={script}
                  onChange={(event) => {
                    setScript(event.target.value);
                    setFormError(null);
                  }}
                  rows={5}
                  maxLength={AVATAR_SCRIPT_MAX_LENGTH}
                  placeholder="例如：春季新品上市，限时优惠进行中！欢迎来到直播间，今天给大家带来三款明星单品，点击下方链接立即抢购。"
                  aria-invalid={formError ? true : undefined}
                />
                <p className="text-[11px] text-muted-foreground">
                  {scriptLength > 0
                    ? `按每秒约 5 字 × 语速 ${speed.toFixed(1)}× 估算，演示视频时长约 ${estimatedSeconds} 秒（4–12 秒，仅字幕排版示意）。`
                    : '口播文案会以字幕排版示意出现在演示视频中，不会合成真实语音。'}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="avatar-speed">语速</Label>
                  <span className="text-xs font-medium tabular-nums text-foreground">{speed.toFixed(1)}×</span>
                </div>
                <input
                  id="avatar-speed"
                  type="range"
                  min={AVATAR_SPEED_MIN}
                  max={AVATAR_SPEED_MAX}
                  step={AVATAR_SPEED_STEP}
                  value={speed}
                  onChange={(event) => setSpeed(clampAvatarSpeed(Number(event.target.value)))}
                  className="h-2 w-full cursor-pointer accent-[hsl(var(--primary))]"
                />
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>慢 {AVATAR_SPEED_MIN.toFixed(1)}×</span>
                  <span>标准 1.0×</span>
                  <span>快 {AVATAR_SPEED_MAX.toFixed(1)}×</span>
                </div>
              </div>

              <div
                className={cn(
                  'space-y-2.5 rounded-xl border p-3.5',
                  consent ? 'border-success/40 bg-success-soft/50' : 'border-border bg-muted/30',
                )}
              >
                <div className="flex items-center gap-2">
                  {consent ? (
                    <ShieldCheck className="h-4 w-4 text-success" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-warning" aria-hidden="true" />
                  )}
                  <p className="text-sm font-semibold text-foreground">
                    授权确认（必填） <span className="text-xs font-normal text-muted-foreground">声明版本 {AVATAR_CONSENT_VERSION}</span>
                  </p>
                </div>
                <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-muted-foreground">
                  {AVATAR_CONSENT_CLAUSES.map((clause) => (
                    <li key={clause}>{clause}</li>
                  ))}
                </ol>
                <label htmlFor="avatar-consent" className="flex cursor-pointer items-start gap-2 rounded-lg bg-card/70 p-2.5 text-sm text-foreground">
                  <input
                    ref={consentRef}
                    id="avatar-consent"
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => {
                      setConsent(event.target.checked);
                      setFormError(null);
                    }}
                    aria-invalid={formError ? true : undefined}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"
                  />
                  <span>我已阅读并同意以上授权声明</span>
                </label>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  提交时将把本次确认（声明版本、声明原文哈希与时间）写入只追加的授权记录，用于合规审计；每次重新生成/重试都会为新任务单独记录。
                </p>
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
                  icon={Play}
                  title="还没有生成任务"
                  description={`选择演示形象与音色，填写口播文案并勾选授权确认后点击“开始生成”，任务进度与演示视频会显示在这里；完成后可预览、下载、保存到素材/作品或重新生成。当前选中的是 ${selectedRole?.name ?? '演示形象'} · ${selectedVoice?.name ?? '演示音色'} · ${avatarAspectRatioLabel(aspectRatio)}。`}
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
          form="avatar-generation-form"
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
