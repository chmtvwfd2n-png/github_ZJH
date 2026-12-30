'use client';

import type { AvatarKey } from '@mfaa/contracts';
import { Info, Layers, Palette, Sparkles } from 'lucide-react';
import { useState } from 'react';

import { BrandLockup } from '@/components/brand/logo';
import { AvatarPicker, UserAvatar } from '@/components/ui/avatar';
import { Badge, DemoBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, FormError, Spinner } from '@/components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';

const COLORS = [
  { name: '主色 Indigo', token: '--primary', className: 'bg-primary', text: 'text-white' },
  { name: '辅助 Violet', token: '--accent', className: 'bg-accent', text: 'text-white' },
  { name: '渐变入口', token: 'brand-gradient', className: 'bg-brand-gradient', text: 'text-white' },
  { name: '页面背景', token: '--background', className: 'bg-background', text: 'text-foreground' },
  { name: '卡片', token: '--card', className: 'bg-card', text: 'text-foreground' },
  { name: '成功', token: '--success', className: 'bg-success', text: 'text-white' },
  { name: '警告 / 演示', token: '--warning', className: 'bg-warning', text: 'text-white' },
  { name: '危险', token: '--destructive', className: 'bg-destructive', text: 'text-white' },
] as const;

export function DesignShowcase() {
  const { toast } = useToast();
  const [avatarKey, setAvatarKey] = useState<AvatarKey | null>('indigo');
  const [progress, setProgress] = useState(42);

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-6">
          <BrandLockup subtitle="设计系统与基础组件验收" />
          <Badge variant="demo">仅开发环境可见 · /design</Badge>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-10 px-4 py-8 md:px-6 md:py-10">
        <section>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
            <Palette className="h-6 w-6 text-primary" aria-hidden="true" />
            设计 Token
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            浅色、干净的 SaaS 风格：淡紫/靛蓝主色，蓝紫渐变只用于核心入口与数字人卡片；圆角卡片、轻阴影、清晰状态。所有 Token 定义在 app/globals.css。
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {COLORS.map((color) => (
              <div key={color.token} className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
                <div className={`flex h-20 items-end p-3 text-xs font-medium ${color.className} ${color.text}`}>{color.name}</div>
                <div className="p-2.5 text-[11px] text-muted-foreground">var({color.token})</div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <p className="text-3xl font-semibold tracking-tight text-foreground">标题 30px / 600</p>
            <p className="text-lg font-semibold text-foreground">小标题 18px / 600</p>
            <p className="text-sm text-muted-foreground">正文 14px · 把想法，变成精彩内容</p>
            <p className="text-xs text-muted-foreground">辅助文字 12px · 2026-12-25 14:30</p>
          </div>
        </section>

        <section className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>按钮 Button</CardTitle>
              <CardDescription>所有提交按钮必须支持 loading 禁用态，防止重复提交。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Button>主按钮</Button>
                <Button variant="gradient">渐变入口</Button>
                <Button variant="secondary">次要按钮</Button>
                <Button variant="outline">描边按钮</Button>
                <Button variant="ghost">幽灵按钮</Button>
                <Button variant="destructive">危险操作</Button>
                <Button variant="link">文字链接</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm">小号</Button>
                <Button size="default">默认</Button>
                <Button size="lg">大号（移动端主操作）</Button>
                <Button size="icon" aria-label="图标按钮">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button disabled>禁用</Button>
                <Button loading>提交中</Button>
                <Button variant="outline" loading>
                  加载中
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>徽标 Badge 与额度</CardTitle>
              <CardDescription>“演示数据 / 模拟生成”使用醒目的琥珀色，与正常状态明确区分。</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2">
              <Badge>默认</Badge>
              <Badge variant="secondary">即将开放</Badge>
              <Badge variant="outline">描边</Badge>
              <Badge variant="success">成功 / 在线</Badge>
              <Badge variant="warning">需授权</Badge>
              <Badge variant="destructive">失败</Badge>
              <DemoBadge />
              <Badge variant="default">200 点</Badge>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>表单控件</CardTitle>
              <CardDescription>输入框、文本域、选择器、错误态与禁用态。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="design-email">邮箱</Label>
                <Input id="design-email" placeholder="name@example.com" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="design-error">错误态</Label>
                <Input id="design-error" defaultValue="not-an-email" aria-invalid="true" aria-describedby="design-error-msg" />
                <p id="design-error-msg" className="text-xs text-destructive">
                  请输入有效的邮箱地址
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="design-disabled">禁用态</Label>
                <Input id="design-disabled" defaultValue="不可编辑" disabled />
              </div>
              <div className="space-y-2">
                <Label htmlFor="design-select">画面比例</Label>
                <Select id="design-select" defaultValue="1:1">
                  <option value="1:1">1:1 方图</option>
                  <option value="3:4">3:4 竖版</option>
                  <option value="16:9">16:9 横版</option>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="design-textarea">提示词</Label>
                <Textarea id="design-textarea" placeholder="例如：春日新品海报，明亮自然光，清爽留白……" />
              </div>
              <FormError message="这是一条表单级错误提示示例。" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>弹窗、Toast 与 Tabs</CardTitle>
              <CardDescription>可交互的反馈组件示例。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="outline">打开弹窗</Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-md">
                    <DialogHeader>
                      <DialogTitle>确认操作</DialogTitle>
                      <DialogDescription>弹窗用于需要用户明确确认的场景，例如授权确认、危险操作与表单补充。</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                      <DialogClose asChild>
                        <Button variant="outline">取消</Button>
                      </DialogClose>
                      <DialogClose asChild>
                        <Button>确认</Button>
                      </DialogClose>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                <Button variant="outline" onClick={() => toast({ title: '操作成功', description: '这是一条成功提示。', variant: 'success' })}>
                  成功 Toast
                </Button>
                <Button variant="outline" onClick={() => toast({ title: '操作失败', description: '这是一条错误提示示例。', variant: 'error' })}>
                  错误 Toast
                </Button>
              </div>
              <Tabs defaultValue="one">
                <TabsList className="w-full">
                  <TabsTrigger value="one" className="flex-1">
                    全部
                  </TabsTrigger>
                  <TabsTrigger value="two" className="flex-1">
                    进行中
                  </TabsTrigger>
                  <TabsTrigger value="three" className="flex-1">
                    已完成
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="one" className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
                  全部任务示例内容。
                </TabsContent>
                <TabsContent value="two" className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
                  进行中任务示例内容。
                </TabsContent>
                <TabsContent value="three" className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
                  已完成任务示例内容。
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>头像 Avatar</CardTitle>
              <CardDescription>8 个原创渐变预设头像，不依赖外部图片。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-3">
                <UserAvatar nickname="小艾" avatarKey={avatarKey} size="sm" />
                <UserAvatar nickname="小艾" avatarKey={avatarKey} size="md" />
                <UserAvatar nickname="小艾" avatarKey={avatarKey} size="lg" />
              </div>
              <AvatarPicker value={avatarKey} onChange={setAvatarKey} nickname="小艾" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>状态 States</CardTitle>
              <CardDescription>每个页面都必须覆盖 loading、empty、error、success 状态。</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-3">
                <Spinner />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>存储空间</span>
                  <span>{progress}%</span>
                </div>
                <Progress value={progress} label="示例进度" />
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={progress}
                  onChange={(event) => setProgress(Number(event.target.value))}
                  aria-label="调整示例进度"
                  className="w-full accent-indigo-600"
                />
              </div>
              <EmptyState icon={Layers} title="暂无内容" description="完成一次创作后，内容会出现在这里。" />
              <ErrorState title="加载失败" description="请检查网络连接后重试。" onRetry={() => toast({ title: '已触发重试（示例）' })} />
            </CardContent>
          </Card>
        </section>

        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 bg-brand-soft p-5 sm:flex-row sm:items-center sm:justify-between md:p-6">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-card text-primary shadow-soft">
                <Info className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-foreground">使用约定</p>
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                  页面只通过设计 Token 与基础组件拼装；Mock 结果必须同时展示 DemoBadge 与结果水印；禁止用纯黑大面积背景或重度玻璃拟态。
                </p>
              </div>
            </div>
            <Button variant="outline" asChild>
              <a href="/app">返回工作台</a>
            </Button>
          </div>
          <CardFooter className="pt-4 text-xs text-muted-foreground">
            移动端验收宽度：375px / 390px / 430px；主要按钮高度 ≥44px，输入框字号 ≥16px。
          </CardFooter>
        </Card>
      </main>
    </div>
  );
}
