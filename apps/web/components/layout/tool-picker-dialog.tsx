'use client';

import { TOOL_CATALOG, availabilityLabel } from '@mfaa/contracts';
import { ArrowRight, Lock } from 'lucide-react';
import { useRouter } from 'next/navigation';

import { ToolIcon } from '@/components/layout/tool-icon';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { availabilityVariant } from '@/lib/availability';

export function ToolPickerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* 关闭后由 DialogContent 统一把焦点归还给打开前的聚焦元素（“开始新的创作”按钮） */}
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>开始新的创作</DialogTitle>
          <DialogDescription>
            选择一个创作工具。当前阶段所有 AI 工具尚未开放生成，点击可查看功能说明与开放计划，不会创建任务或扣除额度。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-2">
          {TOOL_CATALOG.map((tool) => (
            <button
              key={tool.key}
              type="button"
              onClick={() => {
                onOpenChange(false);
                router.push(tool.route);
              }}
              className="flex items-start gap-3 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/30 hover:bg-primary/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <ToolIcon name={tool.icon} className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-foreground">{tool.name}</span>
                  {tool.availability === 'gated' ? <Lock className="h-3 w-3 text-warning" aria-hidden="true" /> : null}
                </span>
                <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">{tool.description}</span>
                <span className="mt-2 flex items-center justify-between gap-2">
                  <Badge variant={availabilityVariant(tool.availability)}>{availabilityLabel(tool.availability)}</Badge>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                </span>
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
