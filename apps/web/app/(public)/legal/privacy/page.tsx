import { FileWarning } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: '隐私政策（占位草案）',
};

const SECTIONS = [
  {
    title: '1. 说明',
    body: '本页面为隐私政策占位草案，用于说明当前阶段系统实际处理的信息范围，不构成正式法律文件。正式上线前必须由专业法律顾问审核，并补充运营主体名称、注册地址、联系方式、数据存储地域、保存期限与第三方共享清单。',
  },
  {
    title: '2. 我们收集的信息',
    body: '为提供账号与工作空间功能，我们收集：邮箱地址、昵称、你主动选择的预设头像标识、加密后的密码哈希；登录时生成会话令牌（仅保存其哈希值）；为安全审计记录截断后的浏览器 User-Agent 与加盐哈希后的 IP 地址。当前阶段不收集手机号、身份证件、人脸、声纹或支付信息。',
  },
  {
    title: '3. 信息的使用目的',
    body: '上述信息仅用于：创建与登录账号、维护登录会话、展示工作空间与额度、保障账号安全、记录审计日志、响应你的数据导出与账户注销请求，以及履行法律规定的义务。我们不会将信息用于个性化广告，也不会出售个人信息。',
  },
  {
    title: '4. 存储与安全',
    body: '本地开发/演示环境使用 SQLite 数据库；生产环境规划使用 PostgreSQL。密码使用 bcrypt 哈希保存，会话令牌与 CSRF 令牌采用随机值，会话 Cookie 设置为 httpOnly、SameSite=Lax，生产环境启用 Secure。接口按最小权限校验资源归属，非成员访问工作空间资源统一返回不存在。日志不记录密码、令牌、密钥或完整提示词。',
  },
  {
    title: '5. 第三方共享与委托处理',
    body: '当前阶段未接入真实第三方 AI 模型、支付机构、微信登录或短信/邮件服务，因此不会向第三方共享你的个人信息。后续接入前，我们会更新本政策，列明第三方名称、处理目的、信息类型与隐私政策链接，并在必要时另行取得你的同意。',
  },
  {
    title: '6. 你的权利',
    body: '你可以在“设置 → 数据与隐私”导出账户数据（JSON 格式，不包含密码、令牌、存储密钥与原始媒体文件），也可以在“设置 → 注销账户”申请注销。注销后，你的邮箱与昵称将被假名化，会话立即失效，上传的素材与创建的作品将被软删除；额度流水、授权记录与审计日志会在法律要求的期限内保留。',
  },
  {
    title: '7. 未成年人保护',
    body: '本服务面向企业用户与成年个人创作者，不面向未满 14 周岁的儿童。若发现误收集了儿童个人信息，我们将尽快删除。',
  },
  {
    title: '8. 联系我们',
    body: '运营主体、个人信息保护负责人联系方式与投诉渠道将在正式上线前填写。当前占位版本不提供正式对外承诺。',
  },
] as const;

export default function PrivacyPage() {
  return (
    <article className="space-y-6">
      <header>
        <p className="text-sm font-medium text-primary">法律文件 · 占位草案</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground md:text-3xl">隐私政策</h1>
        <p className="mt-2 text-sm text-muted-foreground">版本：2026-12-draft · 生效日期与正式版本以法务审核后的文本为准</p>
      </header>

      <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3.5 text-sm leading-relaxed text-warning">
        <FileWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          这是占位草案，不构成正式法律文件。上线前请由专业法律顾问结合《个人信息保护法》《网络安全法》《数据安全法》及适用监管要求修订，并填写真实运营主体与联系方式。
        </p>
      </div>

      <div className="space-y-5">
        {SECTIONS.map((section) => (
          <section key={section.title}>
            <h2 className="text-base font-semibold text-foreground">{section.title}</h2>
            <p className="mt-1.5 text-sm leading-7 text-muted-foreground">{section.body}</p>
          </section>
        ))}
      </div>

      <footer className="flex flex-wrap gap-4 border-t border-border pt-5 text-sm">
        <Link href="/legal/terms" className="font-medium text-primary underline-offset-4 hover:underline">
          查看用户协议（占位）
        </Link>
        <Link href="/help#compliance" className="font-medium text-primary underline-offset-4 hover:underline">
          授权与合规说明
        </Link>
        <Link href="/app/settings" className="font-medium text-primary underline-offset-4 hover:underline">
          前往设置管理数据
        </Link>
      </footer>
    </article>
  );
}
