import { ArrowLeft, Compass } from 'lucide-react';
import Link from 'next/link';

import { BrandLockup } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-12 text-center">
      <BrandLockup subtitle="把想法，变成精彩内容" />
      <span className="mt-8 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <Compass className="h-7 w-7" aria-hidden="true" />
      </span>
      <p className="mt-4 text-sm font-medium text-primary">404</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">页面不存在</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
        你访问的页面可能已移动、尚未开放，或链接有误。可以返回创作中心继续浏览。
      </p>
      <Button asChild className="mt-6">
        <Link href="/app">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          返回创作中心
        </Link>
      </Button>
    </div>
  );
}
