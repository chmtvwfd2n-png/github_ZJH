import { availabilityLabel, type ToolDefinition } from '@mfaa/contracts';
import { ArrowRight, Lock } from 'lucide-react';
import Link from 'next/link';

import { ToolIcon } from '@/components/layout/tool-icon';
import { Badge } from '@/components/ui/badge';
import { availabilityVariant } from '@/lib/availability';
import { cn } from '@/lib/utils';

export function ToolCard({
  tool,
  className,
  gradient = false,
}: {
  tool: ToolDefinition;
  className?: string;
  gradient?: boolean;
}) {
  return (
    <Link
      href={tool.route}
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-2xl border p-4 transition-all hover:-translate-y-0.5 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        gradient
          ? 'border-transparent bg-brand-gradient text-white shadow-card'
          : 'border-border bg-card text-foreground shadow-soft hover:border-primary/30',
        className,
      )}
    >
      {gradient ? (
        <>
          <span aria-hidden="true" className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/10" />
          <span aria-hidden="true" className="pointer-events-none absolute -bottom-12 right-10 h-24 w-24 rounded-full bg-white/10" />
        </>
      ) : null}
      <div className="relative flex items-start justify-between gap-2">
        <span
          className={cn(
            'inline-flex h-10 w-10 items-center justify-center rounded-xl',
            gradient ? 'bg-white/15 text-white' : 'bg-primary/10 text-primary',
          )}
        >
          <ToolIcon name={tool.icon} className="h-5 w-5" />
        </span>
        <Badge
          variant={gradient ? 'secondary' : availabilityVariant(tool.availability)}
          className={gradient ? 'border-white/25 bg-white/15 text-white' : undefined}
        >
          {availabilityLabel(tool.availability)}
        </Badge>
      </div>

      <h3 className={cn('relative mt-3 text-[15px] font-semibold', gradient ? 'text-white' : 'text-foreground')}>{tool.name}</h3>
      <p className={cn('relative mt-1 line-clamp-2 flex-1 text-xs leading-relaxed', gradient ? 'text-white/80' : 'text-muted-foreground')}>
        {tool.description}
      </p>
      <span className={cn('relative mt-3 inline-flex items-center gap-1 text-xs font-medium', gradient ? 'text-white' : 'text-primary')}>
        {tool.availability === 'gated' ? <Lock className="h-3 w-3" aria-hidden="true" /> : null}
        {tool.availability === 'available' ? '开始创作' : '查看说明'}
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
