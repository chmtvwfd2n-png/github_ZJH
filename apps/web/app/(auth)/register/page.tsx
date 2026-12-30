import type { Metadata } from 'next';

import { AuthView } from '@/components/auth/auth-view';

export const metadata: Metadata = {
  title: '注册',
  description: '免费注册 AI 创作工坊，自动获得个人工作空间与初始体验额度。',
};

export default function RegisterPage() {
  return (
    <>
      <div className="mb-6">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">创建账号</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">注册后自动获得个人工作空间与初始体验额度，无需绑定支付方式。</p>
      </div>
      <AuthView mode="register" />
    </>
  );
}
