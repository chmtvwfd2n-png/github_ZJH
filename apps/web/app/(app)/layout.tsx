'use client';

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

import { AppShell } from '@/components/layout/app-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { ApiError } from '@/lib/api';
import { useMe } from '@/lib/queries';

function ShellSkeleton() {
  return (
    <div className="min-h-dvh bg-background" aria-busy="true" aria-label="正在加载工作台">
      <div className="fixed inset-y-0 left-0 hidden w-[248px] flex-col gap-4 border-r border-border bg-card p-4 md:flex">
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <div className="mt-2 space-y-2">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-9 w-full" />
          ))}
        </div>
      </div>
      <div className="md:pl-[248px]">
        <div className="flex h-14 items-center justify-between border-b border-border px-6">
          <Skeleton className="h-4 w-56" />
          <div className="flex gap-2">
            <Skeleton className="h-7 w-24 rounded-full" />
            <Skeleton className="h-9 w-24 rounded-full" />
          </div>
        </div>
        <div className="mx-auto max-w-[1440px] space-y-6 p-4 md:p-8">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-5 w-80 max-w-full" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-28 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-10 w-full max-w-md" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-40 rounded-2xl" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const me = useMe();
  const unauthorized = me.error instanceof ApiError && me.error.status === 401;

  useEffect(() => {
    if (unauthorized) {
      router.replace('/login');
    }
  }, [unauthorized, router]);

  if (me.isPending) {
    return <ShellSkeleton />;
  }

  if (me.isError || !me.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-6">
        <div className="w-full max-w-md">
          <ErrorState
            title={unauthorized ? '登录状态已失效' : '无法加载工作台'}
            description={unauthorized ? '正在前往登录页，请稍候…' : me.error instanceof Error ? me.error.message : '请检查网络后重试。'}
            onRetry={unauthorized ? undefined : () => void me.refetch()}
            retrying={me.isFetching}
          />
        </div>
      </div>
    );
  }

  return <AppShell me={me.data}>{children}</AppShell>;
}
