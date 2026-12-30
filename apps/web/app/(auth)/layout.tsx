import { PRODUCT } from '@mfaa/contracts';
import { Coins, Image as ImageIcon, ShieldCheck, Sparkles } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { BrandLockup } from '@/components/brand/logo';
import { SkipToMainLink } from '@/components/layout/skip-to-main-link';

const HIGHLIGHTS = [
  { icon: Sparkles, title: '从想法到成片', description: '文生图、图生图、数字人口播，一个工作台完成营销内容创作。' },
  { icon: ImageIcon, title: '素材统一管理', description: '图片、音频、视频集中沉淀，随时用于下一次创作。' },
  { icon: Coins, title: '额度清晰可查', description: '每一次消耗与退回都有流水记录，任务进度双端同步。' },
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* 跳过导航：首次 Tab 出现，Enter 后焦点直达表单所在主内容区（跳过左侧品牌介绍区） */}
      <SkipToMainLink />
      <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-brand-gradient p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div>
          <Link href="/login" className="inline-flex items-center">
            <BrandLockup dark subtitle="营销内容创作工作台" />
          </Link>
        </div>

        <div className="relative z-10 max-w-lg">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-white/90">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            当前为 Mock 演示阶段 · 不调用真实第三方模型
          </p>
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-balance xl:text-4xl">
            {PRODUCT.slogan}
          </h1>
          <p className="mt-4 text-base leading-relaxed text-white/80">
            面向中小企业市场人员、电商商家与个人创作者的 AI 创作工作台。电脑端专注效率，手机端随时开始。
          </p>
          <ul className="mt-10 space-y-5">
            {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
              <li key={title} className="flex gap-3.5">
                <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="mt-0.5 block text-sm leading-relaxed text-white/70">{description}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs leading-relaxed text-white/60">
          演示阶段所有生成结果均会标注“演示数据 · 模拟生成”。真实模型、支付与微信登录将在具备官方文档与资质后接入。
        </p>

        <div aria-hidden="true" className="pointer-events-none absolute -right-24 top-24 h-72 w-72 rounded-full bg-white/10 blur-2xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-20 left-1/3 h-80 w-80 rounded-full bg-indigo-950/20 blur-3xl" />
      </aside>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex min-h-dvh flex-col px-5 py-8 focus:outline-none sm:px-8 lg:justify-center lg:px-12 xl:px-20"
      >
        <div className="mx-auto w-full max-w-md">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <Link href="/login">
              <BrandLockup subtitle="把想法，变成精彩内容" />
            </Link>
          </div>
          <div className="rounded-3xl border border-border bg-card p-6 shadow-card sm:p-8">{children}</div>
          <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
            继续即表示你已阅读并同意
            <Link href="/legal/terms" className="mx-1 text-primary underline underline-offset-2 hover:decoration-2">
              用户协议
            </Link>
            与
            <Link href="/legal/privacy" className="mx-1 text-primary underline underline-offset-2 hover:decoration-2">
              隐私政策
            </Link>
            （占位草案）。
          </p>
        </div>
      </main>
      </div>
    </>
  );
}
