import type { ReactNode } from 'react';

import { PublicHeader } from '@/components/layout/public-header';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <PublicHeader />
      <main className="mx-auto max-w-3xl px-4 py-8 md:px-6 md:py-12">{children}</main>
    </div>
  );
}
