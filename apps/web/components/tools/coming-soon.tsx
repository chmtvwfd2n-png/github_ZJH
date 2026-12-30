'use client';

import { ArrowLeft, Check, Clock, Lock, ShieldAlert } from 'lucide-react';
import Link from 'next/link';

import { ToolIcon } from '@/components/layout/tool-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { AvailabilityBadgeVariant } from '@/lib/availability';

export interface ComingSoonProps {
  title: string;
  description: string;
  icon: string;
  badge: string;
  badgeVariant: AvailabilityBadgeVariant;
  note: string;
  category?: string;
  gated?: boolean;
}

export function ComingSoon({ title, description, icon, badge, badgeVariant, note, category, gated = false }: ComingSoonProps) {
  return (
    <div className="mx-auto max-w-3xl space-y-4 md:space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/app" className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          创作中心
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-foreground">{title}</span>
      </div>

      <Card className="overflow-hidden">
        <div className="bg-brand-soft px-5 py-6 md:px-8 md:py-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-card text-primary shadow-soft">
              <ToolIcon name={icon} className="h-7 w-7" />
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {category ? <Badge variant="outline" className="bg-card">{category}</Badge> : null}
              <Badge variant={badgeVariant}>{badge}</Badge>
            </div>
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-foreground md:text-3xl">{title}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground md:text-base">{description}</p>
        </div>

        <div className="space-y-5 p-5 md:p-8">
          <div className="flex items-start gap-3 rounded-xl border border-border bg-background px-4 py-3.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-foreground">开放计划</p>
              <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{note}</p>
            </div>
          </div>

          {gated ? (
            <div className="flex items-start gap-3 rounded-xl border border-warning/25 bg-warning-soft px-4 py-3.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-warning">敏感深度合成能力 · 默认禁用</p>
                <p className="mt-0.5 text-sm leading-relaxed text-warning/90">
                  视频换人涉及人物形象替换，只有在具备合法授权、真实内容审核能力并完成合规评估与开关确认后才可能开放。当前不提供真实或模拟的提交流程，也不会收集或上传任何人脸素材。
                </p>
              </div>
            </div>
          ) : null}

          <ul className="grid gap-2 sm:grid-cols-3">
            <li className="flex items-center gap-2 rounded-xl border border-border px-3 py-2.5 text-sm text-foreground">
              <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              入口与说明页可用
            </li>
            <li className="flex items-center gap-2 rounded-xl border border-border px-3 py-2.5 text-sm text-muted-foreground">
              <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              接口与数据模型已预留
            </li>
            <li className="flex items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2.5 text-sm text-muted-foreground">
              <Lock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              内容生成 · 暂未开放
            </li>
          </ul>

          <div className="rounded-xl bg-muted/60 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            当前页面不会创建生成任务，也不会扣除任何额度。后续开放的 Mock 演示流程会明确标注“演示数据 · 模拟生成”，不会伪装成真实模型输出。
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button asChild className="w-full sm:w-auto">
              <Link href="/app">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                返回创作中心
              </Link>
            </Button>
            <Button asChild variant="outline" className="w-full sm:w-auto">
              <Link href="/help">查看帮助中心</Link>
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
