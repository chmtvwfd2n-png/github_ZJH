'use client';

import { createContext, forwardRef, useContext, type ComponentPropsWithoutRef, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

interface FilterTabsContextValue {
  value: string;
  onValueChange: (value: string) => void;
}

const FilterTabsContext = createContext<FilterTabsContextValue | null>(null);

/**
 * 分段筛选按钮组（外观与 Tabs 一致，语义为 role="group" + 按钮 aria-pressed）。
 * 适用于“切换筛选条件并重渲染同一区域内容”的场景（任务中心状态筛选、额度流水类型筛选）：
 * 与 Radix Tabs 不同，不会生成指向不存在 tabpanel 的 aria-controls；真正带面板的页签请使用 components/ui/tabs。
 */
export function FilterTabs({
  value,
  onValueChange,
  label,
  className,
  children,
}: {
  value: string;
  onValueChange: (value: string) => void;
  /** 按钮组的可访问名称（role="group" 的 aria-label） */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <FilterTabsContext.Provider value={{ value, onValueChange }}>
      <div role="group" aria-label={label} className={className}>
        {children}
      </div>
    </FilterTabsContext.Provider>
  );
}

export const FilterTabsList = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<'div'>>(function FilterTabsList(
  { className, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn('inline-flex h-10 items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground', className)}
      {...props}
    />
  );
});

export const FilterTabsTrigger = forwardRef<
  HTMLButtonElement,
  Omit<ComponentPropsWithoutRef<'button'>, 'value' | 'onClick' | 'type'> & { value: string }
>(function FilterTabsTrigger({ value, className, children, ...props }, ref) {
  const context = useContext(FilterTabsContext);
  if (!context) {
    throw new Error('FilterTabsTrigger 必须在 FilterTabs 内使用');
  }
  const active = context.value === value;
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={active}
      onClick={() => context.onValueChange(value)}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
        active ? 'bg-card text-foreground shadow-sm' : 'hover:text-foreground',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
});
