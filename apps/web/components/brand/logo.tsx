'use client';

import { PRODUCT } from '@mfaa/contracts';
import { useId } from 'react';

import { cn } from '@/lib/utils';

/** 原创品牌标识：圆角渐变方块 + 抽象“创意星芒”，不复制任何现有品牌资产。 */
export function BrandMark({ className, monochrome = false }: { className?: string; monochrome?: boolean }) {
  const gradientId = useId();
  return (
    <svg viewBox="0 0 40 40" className={cn('h-9 w-9 shrink-0', className)} aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          {monochrome ? (
            <>
              <stop stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#E0E7FF" />
            </>
          ) : (
            <>
              <stop stopColor="#5B5BF6" />
              <stop offset="1" stopColor="#8E6BFF" />
            </>
          )}
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill={`url(#${gradientId})`} />
      <path
        d="M20 7.5L22.9 16.1L31.5 19L22.9 21.9L20 30.5L17.1 21.9L8.5 19L17.1 16.1L20 7.5Z"
        fill={monochrome ? '#5B5BF6' : '#FFFFFF'}
      />
      <circle cx="29.5" cy="10.5" r="2.1" fill={monochrome ? '#5B5BF6' : '#FFFFFF'} fillOpacity="0.9" />
    </svg>
  );
}

export function BrandLockup({
  compact = false,
  dark = false,
  subtitle,
  className,
}: {
  compact?: boolean;
  dark?: boolean;
  subtitle?: string;
  className?: string;
}) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <BrandMark className={compact ? 'h-8 w-8' : 'h-9 w-9'} monochrome={dark} />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className={cn('truncate text-[15px] font-semibold tracking-tight', dark ? 'text-white' : 'text-foreground')}>
          {PRODUCT.name}
        </span>
        {subtitle ? (
          <span className={cn('truncate text-[11px]', dark ? 'text-white/70' : 'text-muted-foreground')}>{subtitle}</span>
        ) : null}
      </span>
    </span>
  );
}
