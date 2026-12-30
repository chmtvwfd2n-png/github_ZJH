import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { DesignShowcase } from '@/components/design/design-showcase';

export const metadata: Metadata = {
  title: '设计系统',
  robots: { index: false, follow: false },
};

/** 开发环境专用：集中验收 Design Token 与基础组件；生产构建中不暴露。 */
export default function DesignPage() {
  if (process.env.NODE_ENV === 'production') {
    notFound();
  }
  return <DesignShowcase />;
}
