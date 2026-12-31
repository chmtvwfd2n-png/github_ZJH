import Link from 'next/link';

import { BrandLockup } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';

export function PublicHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
      <div className="mx-auto flex min-h-14 max-w-5xl flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-2 md:px-6">
        <Link href="/app" className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <BrandLockup compact subtitle="把想法，变成精彩内容" />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/login">登录</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/register">免费注册</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}
