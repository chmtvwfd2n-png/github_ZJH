import type { ReactNode } from 'react';

import { PublicHeader } from '@/components/layout/public-header';
import { SkipToMainLink } from '@/components/layout/skip-to-main-link';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <SkipToMainLink />
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-8 focus:outline-none md:px-6 md:py-12">
        {children}
      </main>
    </div>
  );
}
