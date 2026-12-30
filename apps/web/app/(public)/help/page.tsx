import { BookOpen, CircleHelp, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { PublicHeader } from '@/components/layout/public-header';
import { SkipToMainLink } from '@/components/layout/skip-to-main-link';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = {
  title: '帮助中心',
  description: '新手教程、常见问题、生成失败排查与授权合规说明。',
};

const SECTIONS = [
  { id: 'getting-started', title: '新手教程', description: '从注册登录到工作空间的完整入门', icon: BookOpen },
  { id: 'faq', title: '常见问题', description: '关于演示模式、额度、工作空间与支付', icon: CircleHelp },
  { id: 'troubleshooting', title: '生成失败怎么办', description: '错误排查思路与额度退回规则', icon: TriangleAlert },
  { id: 'compliance', title: '授权与合规说明', description: '肖像与声音授权、AI 标识与内容规范', icon: ShieldCheck },
] as const;

export default function HelpPage() {
  return (
    <div className="min-h-dvh bg-background">
      <SkipToMainLink />
      <PublicHeader />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-5xl px-4 py-8 focus:outline-none md:px-6 md:py-12"
      >
        <div className="max-w-2xl">
          <Badge variant="demo">Mock 演示阶段 · 使用说明</Badge>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-foreground md:text-3xl">帮助中心</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground md:text-base">
            这里整理了当前阶段的 Mock 演示使用说明。请注意：当前仅文生图、图生图、数字人口播、文生视频、图生视频、高清修复、视频反推提示词与混剪开放（均为模拟演示），其余 AI 工具显示“即将开放”，页面会明确说明，不会假装生成成功。
          </p>
        </div>

        <nav aria-label="帮助主题" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SECTIONS.map(({ id, title, description, icon: Icon }) => (
            <a
              key={id}
              href={`#${id}`}
              className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft transition-colors hover:border-primary/30 hover:bg-primary/[0.02]"
            >
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-foreground">{title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{description}</span>
              </span>
            </a>
          ))}
        </nav>

        <div className="mt-8 space-y-5">
          <HelpSection id="getting-started" title="新手教程" icon={BookOpen}>
            <ol className="list-decimal space-y-3 pl-5">
              <li>
                <strong className="text-foreground">注册或演示登录。</strong>
                使用邮箱注册，或在登录页点击“演示账号一键登录”（仅演示模式可用）。注册后系统会自动创建个人工作空间、开通免费套餐，并赠送 200 点初始体验额度，同时在额度流水中记录一笔“赠送”。
              </li>
              <li>
                <strong className="text-foreground">认识工作台。</strong>
                桌面端左侧为固定导航，顶部显示当前工作空间、网络状态、引擎模式、可用额度与账户菜单；手机端使用底部导航（首页、素材、作品、我的），顶部展示产品名与账户入口。
              </li>
              <li>
                <strong className="text-foreground">切换与新建工作空间。</strong>
                点击左侧导航顶部的工作空间名称即可切换，或选择“新建工作空间”。每个工作空间拥有独立的额度、订阅与素材；每位用户最多创建 5 个工作空间。
              </li>
              <li>
                <strong className="text-foreground">当前阶段可以做什么。</strong>
                注册登录、会话管理、修改昵称与预设头像、新建/改名工作空间、上传与管理素材、文生图/图生图（模拟演示）、数字人口播（模拟演示，使用预设演示形象与演示音色，提交前需勾选授权确认）、文生视频（模拟演示，动态图形与文字排版示意视频）、图生视频（模拟演示，参考图镜头缩放/平移运动与文字排版示意视频）、高清修复（模拟演示，本地 Lanczos3 放大与可选锐化，非 AI 超分）、视频反推提示词（模拟演示，不解析视频内容，仅按文件信息与选项生成结构化提示词模板与结果卡片）、混剪（模拟演示，2–6 个图片/视频素材按顺序合成无音轨演示视频：图片做镜头运动示意，视频仅显示占位卡不解析画面，支持硬切/叠化与可选字幕）、在任务中心查看进度/取消/重试、在作品库查看/收藏/重命名/删除/再次创作、查看额度流水与套餐展示、导出账户数据、注销账户。其余 AI 工具（视频换人）显示“即将开放 · 需授权”，点击可查看说明，不会假装生成成功或扣费。
              </li>
              <li>
                <strong className="text-foreground">创作流程（当前可用）。</strong>
                上传素材（可选）→ 文生图/图生图（模拟演示）、数字人口播（选择演示形象/音色、填写口播文案、勾选授权确认）、文生视频（填写画面描述、选择风格/比例/时长）、图生视频（选择参考图、填写画面描述与运动幅度/风格/比例/时长）、高清修复（选择图片素材、设置放大倍数与锐化强度）、视频反推提示词（选择视频、复用目标与分析重点，生成提示词模板与结果卡片）或混剪（按顺序选择 2–6 个图片/视频素材、设置比例/总时长/转场/可选字幕）→ 在工具页或任务中心查看任务进度 → 预览/下载/保存到素材与作品 → 在作品库统一管理作品 → 额度流水出现消耗记录。Mock 结果带有“演示生成/演示结果 · 模拟生成”水印与元数据标识。
              </li>
            </ol>
          </HelpSection>

          <HelpSection id="faq" title="常见问题" icon={CircleHelp}>
            <dl className="space-y-5">
              <Faq q="为什么有些工具卡片显示“即将开放”？">
                为避免“点击后假装生成成功”，尚未实现的工具（视频换人等）只提供说明页，不提供提交入口，也不会创建任务或扣除额度。目前开放的是文生图、图生图、数字人口播、文生视频、图生视频、高清修复、视频反推提示词与混剪（均为模拟演示）。
              </Faq>
              <Faq q="演示账号是什么？安全吗？">
                演示账号是 seed 写入的内置账号，仅用于体验流程，登录按钮明确标注为“演示账号一键登录”，不连接微信或任何真实第三方账号。生产环境应设置 DEMO_MODE=false 关闭演示登录。
              </Faq>
              <Faq q="当前额度会消耗吗？">
                会。文生图 10 点/张、图生图 15 点/次、数字人口播 15 点/100 字（不足 100 字按 100 字计）、文生视频 10 点/秒（4/6/8 秒 = 40/60/80 点）、图生视频 15 点/秒（4/6/8 秒 = 60/90/120 点）、高清修复 2× = 10 点 / 4× = 20 点、视频反推提示词 15 点/次、混剪 12 点/秒（4/6/8 秒 = 48/72/96 点，与素材数量无关）（均为占位价格）。提交任务时按服务端预估扣减；任务失败、超时或你主动取消时会自动退回，并在“额度与套餐 → 额度流水”中记录一笔“退回”。当前为模拟演示，不会产生真实费用，也不会发起支付。
              </Faq>
              <Faq q="为什么顶部显示“模拟引擎 · Mock”？">
                当前未接入任何真实模型供应商，系统如实显示为模拟模式。接入真实供应商前，需先确定官方接口文档、密钥、计费与内容审核要求。
              </Faq>
              <Faq q="忘记密码怎么办？">
                当前阶段未接入邮件或短信服务，暂不支持自助找回密码。可使用演示账号体验，或重新注册一个邮箱。
              </Faq>
              <Faq q="可以升级套餐或付款吗？">
                不可以。套餐页只做展示，按钮显示“支付即将开放”。在具备支付资质与正式配置前，不会发起扣款、不会自动续费，也不会伪造支付成功。
              </Faq>
              <Faq q="手机端可以使用吗？">
                可以。本应用是响应式 Web，适配 375px、390px、430px 宽度，并支持 PWA：可在浏览器中“添加到主屏幕/安装应用”，断网时访问页面会显示“当前离线”提示页与重试连接。离线时仅能查看提示页，创作、素材与作品数据仍需联网；小程序尚未支持。
              </Faq>
            </dl>
          </HelpSection>

          <HelpSection id="troubleshooting" title="生成失败怎么办" icon={TriangleAlert}>
            <p>
              文生图/图生图、数字人口播、文生视频、图生视频、高清修复、视频反推提示词与混剪均为模拟演示，理论上不会因外部服务失败；若任务显示失败（例如输入不合法、参考图/待修复图片/待分析视频/混剪素材已被删除、本地合成组件不可用或内部错误），请按以下思路排查：
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>在任务详情或任务中心查看错误码与可读的错误说明，不要只重复点击提交。</li>
              <li>常见原因包括：提示词或参考素材不符合内容规范、可用额度不足、参考素材已被删除、生成服务超时或暂时不可用。</li>
              <li>因系统原因失败或用户主动取消的任务，额度会自动退回，并在“额度与套餐 → 额度流水”中显示一笔“退回”记录；同一任务的退款只会发生一次。</li>
              <li>点击“重试”会创建一个新任务并重新计价，原失败任务仍保留用于追溯。</li>
              <li>如果任务显示失败但额度流水没有对应退回，请记录任务 ID 与时间，并联系运营支持（联系方式待正式上线前填写）。</li>
            </ul>
          </HelpSection>

          <HelpSection id="compliance" title="授权与合规说明" icon={ShieldCheck}>
            <ul className="list-disc space-y-2.5 pl-5">
              <li>
                数字人、视频换人等能力可能涉及深度合成。当前数字人口播为 Mock 演示：仅使用平台预设演示形象与演示音色，不合成真实语音与口型，不开放上传真人肖像或声音克隆；提交前须勾选授权确认（确认声明版本、原文哈希与时间会写入只追加的授权记录）。使用任何涉及深度合成的能力前，你须确认对相关肖像、声音及文案拥有合法权利或已取得充分授权，不得用于冒充他人、诈骗、虚假广告或误导公众。
              </li>
              <li>
                视频换人属于敏感深度合成能力，当前真实能力与 Mock 流程默认均不开放；只有在完成授权、真实内容审核接入、合规评估与开关确认后才可能启用。
              </li>
              <li>
                所有 AI 生成或模拟生成的内容都会带有明确标识（界面徽标、结果可见水印与文件元数据），用户不得删除、篡改或隐匿标识后对外传播。
              </li>
              <li>
                系统默认开启文本基础规则校验，但它不等同于完整的内容安全审核；未接入真实审核能力前，界面不会显示“已通过内容审核”。
              </li>
              <li>
                本页与《用户协议》《隐私政策》均为占位说明，不构成法律意见。上线前需由你结合业务资质与专业法律意见，就算法备案、生成式 AI 合规、个人信息保护、内容标识等事项逐项确认。
              </li>
            </ul>
          </HelpSection>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6 text-sm">
          <p className="text-muted-foreground">需要回到工作台？</p>
          <div className="flex gap-4">
            <Link href="/app" className="font-medium text-primary underline-offset-4 hover:underline">
              返回工作台
            </Link>
            <Link href="/legal/privacy" className="font-medium text-primary underline-offset-4 hover:underline">
              隐私政策（占位）
            </Link>
            <Link href="/legal/terms" className="font-medium text-primary underline-offset-4 hover:underline">
              用户协议（占位）
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

function HelpSection({
  id,
  title,
  icon: Icon,
  children,
}: {
  id: string;
  title: string;
  icon: typeof BookOpen;
  children: ReactNode;
}) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm leading-relaxed text-muted-foreground [&_strong]:font-medium">{children}</CardContent>
    </Card>
  );
}

function Faq({ q, children }: { q: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm font-medium text-foreground">{q}</dt>
      <dd className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{children}</dd>
    </div>
  );
}
