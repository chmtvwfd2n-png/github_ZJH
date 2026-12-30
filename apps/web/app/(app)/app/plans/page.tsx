'use client';

import type { CreditLedgerType, LedgerEntryDto } from '@mfaa/contracts';
import { Check, Coins, CreditCard, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';

import { useWorkspace } from '@/components/layout/workspace-context';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { FilterTabs, FilterTabsList, FilterTabsTrigger } from '@/components/ui/filter-tabs';
import { formatBytes, formatCredits, formatDateTime, formatPrice } from '@/lib/format';
import { usePlans, useWorkspaceLedger, useWorkspaceSubscription, useWorkspaceUsage } from '@/lib/queries';
import { cn } from '@/lib/utils';

type LedgerFilter = 'ALL' | CreditLedgerType;

const LEDGER_TABS: Array<{ value: LedgerFilter; label: string }> = [
  { value: 'ALL', label: '全部' },
  { value: 'GRANT', label: '赠送' },
  { value: 'CONSUME', label: '消耗' },
  { value: 'REFUND', label: '退回' },
];

const LEDGER_META: Record<CreditLedgerType, { label: string; variant: NonNullable<BadgeProps['variant']> }> = {
  GRANT: { label: '赠送', variant: 'success' },
  CONSUME: { label: '消耗', variant: 'warning' },
  REFUND: { label: '退回', variant: 'default' },
  ADJUST: { label: '调整', variant: 'outline' },
};

export default function PlansPage() {
  const { workspace } = useWorkspace();
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('ALL');
  const plans = usePlans();
  const subscription = useWorkspaceSubscription(workspace.id);
  const usage = useWorkspaceUsage(workspace.id);
  const ledger = useWorkspaceLedger(workspace.id, ledgerFilter);

  const currentPlanCode = subscription.data?.subscription.plan.code ?? workspace.plan.code;

  return (
    <div className="space-y-6 md:space-y-8">
      <header>
        <h1 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">额度与套餐</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          查看当前套餐、可用额度与每一笔额度流水。当前为展示阶段，支付能力尚未接入。
        </p>
      </header>

      <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3.5 text-sm text-warning">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="leading-relaxed">
          <span className="font-medium">支付功能尚未开放：</span>
          当前不会发起任何扣款、不会自动续费，也不会伪造支付成功。套餐价格与额度为可配置占位值，正式上线前需完成支付资质与法务审核。
        </p>
      </div>

      {/* 当前套餐概览 */}
      <section aria-label="当前套餐">
        {subscription.isPending || usage.isPending ? (
          <Skeleton className="h-36 rounded-2xl" />
        ) : subscription.isError ? (
          <ErrorState
            title="当前订阅加载失败"
            description={subscription.error instanceof Error ? subscription.error.message : '请稍后重试。'}
            onRetry={() => void subscription.refetch()}
            retrying={subscription.isFetching}
          />
        ) : subscription.data ? (
          <Card className="overflow-hidden">
            <div className="grid gap-4 p-5 md:grid-cols-3 md:p-6">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <CreditCard className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">当前套餐</p>
                  <p className="mt-0.5 text-lg font-semibold text-foreground">{subscription.data.subscription.plan.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    状态 {subscription.data.subscription.status === 'ACTIVE' ? '生效中' : subscription.data.subscription.status} · 本周期至 {formatDateTime(subscription.data.subscription.periodEnd)}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Coins className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">可用额度</p>
                  <p className="mt-0.5 text-lg font-semibold text-foreground">{formatCredits(usage.data?.creditsAvailable ?? workspace.creditsAvailable)} 点</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">套餐每月赠送 {formatCredits(subscription.data.subscription.plan.monthlyCredits)} 点</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">存储空间</p>
                  <p className="mt-0.5 text-lg font-semibold text-foreground">
                    {formatBytes(usage.data?.storageUsedBytes ?? 0)}
                    <span className="text-sm font-normal text-muted-foreground"> / {formatBytes(usage.data?.storageQuotaBytes ?? workspace.storageQuotaMb * 1024 * 1024)}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">仅统计未删除的素材</p>
                </div>
              </div>
            </div>
          </Card>
        ) : null}
      </section>

      {/* 套餐列表 */}
      <section aria-label="可选套餐" className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">套餐对比</h2>
          <p className="mt-1 text-sm text-muted-foreground">以下价格与权益为占位配置，可随业务定价调整。</p>
        </div>

        {plans.isPending ? (
          <div className="grid gap-4 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-80 rounded-2xl" />
            ))}
          </div>
        ) : plans.isError || !plans.data ? (
          <ErrorState
            title="套餐列表加载失败"
            description={plans.error instanceof Error ? plans.error.message : '请稍后重试。'}
            onRetry={() => void plans.refetch()}
            retrying={plans.isFetching}
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            {plans.data.items.map((plan) => {
              const isCurrent = plan.code === currentPlanCode;
              const highlighted = plan.code === 'creator';
              return (
                <Card
                  key={plan.id}
                  className={cn(
                    'relative flex flex-col',
                    isCurrent && 'border-primary/50 ring-1 ring-primary/20',
                    highlighted && !isCurrent && 'border-primary/20',
                  )}
                >
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle>{plan.name}</CardTitle>
                      {isCurrent ? <Badge>当前套餐</Badge> : highlighted ? <Badge variant="secondary">推荐（规划）</Badge> : null}
                    </div>
                    <CardDescription>{plan.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-3xl font-semibold tracking-tight text-foreground">{formatPrice(plan.priceCents)}</span>
                      {plan.priceCents > 0 ? <span className="text-sm text-muted-foreground">/ 月</span> : null}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      每月 {formatCredits(plan.monthlyCredits)} 点 · {formatBytes(plan.storageQuotaMb * 1024 * 1024)} 素材空间
                    </p>
                    <ul className="mt-4 flex-1 space-y-2.5">
                      {plan.features.map((feature) => (
                        <li key={feature} className="flex items-start gap-2 text-sm text-foreground">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                    <Button
                      type="button"
                      variant={isCurrent ? 'outline' : 'default'}
                      className="mt-5 w-full"
                      disabled
                      title={isCurrent ? '当前正在使用该套餐' : '支付功能尚未开放'}
                    >
                      {isCurrent ? '当前套餐' : '支付即将开放'}
                    </Button>
                    {!isCurrent ? (
                      <p className="mt-2 text-center text-[11px] text-muted-foreground">未具备支付资质前不会发起扣款</p>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* 额度流水 */}
      <section aria-label="额度流水">
        <Card>
          <CardHeader className="gap-3 md:flex-row md:items-center md:justify-between md:space-y-0">
            <div>
              <CardTitle>额度流水</CardTitle>
              <CardDescription>每次赠送、消耗与退回都会写入不可修改的流水记录，展示最近 20 条。</CardDescription>
            </div>
            <FilterTabs
              value={ledgerFilter}
              onValueChange={(value) => setLedgerFilter(value as LedgerFilter)}
              label="按流水类型筛选"
            >
              <FilterTabsList className="w-full md:w-auto">
                {LEDGER_TABS.map((tab) => (
                  <FilterTabsTrigger key={tab.value} value={tab.value} className="flex-1 md:flex-none">
                    {tab.label}
                  </FilterTabsTrigger>
                ))}
              </FilterTabsList>
            </FilterTabs>
          </CardHeader>
          <CardContent>
            {ledger.isPending ? (
              <div className="space-y-2" aria-busy="true">
                {Array.from({ length: 4 }).map((_, index) => (
                  <Skeleton key={index} className="h-14 w-full" />
                ))}
              </div>
            ) : ledger.isError || !ledger.data ? (
              <ErrorState
                title="额度流水加载失败"
                description={ledger.error instanceof Error ? ledger.error.message : '请稍后重试。'}
                onRetry={() => void ledger.refetch()}
                retrying={ledger.isFetching}
              />
            ) : ledger.data.items.length === 0 ? (
              <EmptyState icon={Coins} title="暂无额度流水" description="切换其他筛选条件，或完成一次创作后再来查看。" />
            ) : (
              <>
                {/* 桌面端表格 */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th scope="col" className="py-2.5 pr-3 font-medium">时间</th>
                        <th scope="col" className="py-2.5 pr-3 font-medium">类型</th>
                        <th scope="col" className="py-2.5 pr-3 font-medium">说明</th>
                        <th scope="col" className="py-2.5 pr-3 text-right font-medium">变动</th>
                        <th scope="col" className="py-2.5 text-right font-medium">变动后余额</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledger.data.items.map((entry) => (
                        <LedgerRow key={entry.id} entry={entry} />
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* 手机端卡片列表 */}
                <ul className="divide-y divide-border md:hidden">
                  {ledger.data.items.map((entry) => {
                    const meta = LEDGER_META[entry.type];
                    return (
                      <li key={entry.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Badge variant={meta.variant}>{meta.label}</Badge>
                            <span className="text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
                          </div>
                          <p className="mt-1 truncate text-sm text-foreground">{entry.note ?? '额度变动'}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">变动后余额 {formatCredits(entry.balanceAfter)} 点</p>
                        </div>
                        <span className={cn('shrink-0 text-base font-semibold tabular-nums', entry.amount >= 0 ? 'text-success' : 'text-foreground')}>
                          {entry.amount > 0 ? '+' : ''}
                          {formatCredits(entry.amount)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function LedgerRow({ entry }: { entry: LedgerEntryDto }) {
  const meta = LEDGER_META[entry.type];
  return (
    <tr className="border-b border-border/70 last:border-0">
      <td className="whitespace-nowrap py-3 pr-3 text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</td>
      <td className="py-3 pr-3">
        <Badge variant={meta.variant}>{meta.label}</Badge>
      </td>
      <td className="max-w-[320px] py-3 pr-3">
        <span className="block truncate text-foreground">{entry.note ?? '额度变动'}</span>
        {entry.jobId ? <span className="block truncate text-[11px] text-muted-foreground">任务 {entry.jobId}</span> : null}
      </td>
      <td className={cn('whitespace-nowrap py-3 pr-3 text-right font-medium tabular-nums', entry.amount >= 0 ? 'text-success' : 'text-foreground')}>
        {entry.amount > 0 ? '+' : ''}
        {formatCredits(entry.amount)} 点
      </td>
      <td className="whitespace-nowrap py-3 text-right tabular-nums text-muted-foreground">{formatCredits(entry.balanceAfter)} 点</td>
    </tr>
  );
}
