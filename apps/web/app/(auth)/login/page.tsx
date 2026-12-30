import type { Metadata } from 'next';

import { AuthView } from '@/components/auth/auth-view';

export const metadata: Metadata = {
  title: '登录',
  description: '登录 AI 创作工坊，开始你的营销内容创作。',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string }>;
}) {
  const { deleted } = await searchParams;
  const notice = deleted === '1' ? '账户已注销，所有会话已失效。感谢你的使用。' : null;

  return (
    <>
      <div className="mb-6">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">欢迎回来</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">登录后继续你的创作，或使用演示账号快速体验完整流程。</p>
      </div>
      <AuthView mode="login" notice={notice} />
    </>
  );
}
