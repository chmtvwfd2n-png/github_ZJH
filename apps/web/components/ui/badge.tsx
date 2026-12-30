import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';

import { cn } from '@/lib/utils';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary/10 text-primary',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'border-border bg-card text-muted-foreground',
        success: 'border-transparent bg-success-soft text-success',
        warning: 'border-warning/15 bg-warning-soft text-warning',
        destructive: 'border-transparent bg-destructive-soft text-destructive',
        demo: 'border-warning/25 bg-warning-soft text-warning',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

/** Mock / 模拟生成结果的显著标识；不得省略或隐藏。 */
export function DemoBadge({ className, label = '演示数据 · 模拟生成' }: { className?: string; label?: string }) {
  return (
    <Badge variant="demo" className={className}>
      {label}
    </Badge>
  );
}
