import { FileWarning } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: '用户协议（占位草案）',
};

const SECTIONS = [
  {
    title: '1. 说明',
    body: '本页面为用户协议占位草案，不构成正式法律文件。正式上线前必须由专业法律顾问审核，并补充运营主体、服务范围、费用与退款规则、争议解决方式与联系方式。',
  },
  {
    title: '2. 服务内容与当前阶段状态',
    body: '本产品是面向营销内容创作的 AI 工作台。当前为 Mock 演示阶段，提供账号与工作空间、素材库、任务中心、作品库、文生图与图生图（模拟演示，结果为本地程序合成的演示图片）、数字人口播（模拟演示，仅使用预设演示形象与演示音色，结果为本地程序合成的示例视频，不含真实语音与口型，提交前需完成授权确认并写入授权记录）、文生视频（模拟演示，结果为本地程序合成的动态图形与文字排版示意视频）、图生视频（模拟演示，结果为本地程序合成的参考图镜头运动与文字排版示意视频）、高清修复（模拟演示，由本地程序做 Lanczos 重采样放大与可选锐化，非 AI 超分）、视频反推提示词（模拟演示，不解析视频内容，仅根据文件信息与选项生成结构化提示词模板与结果卡片）、额度与套餐展示、设置与帮助说明；其余 AI 工具尚未开放，页面会明确标注“即将开放”。当前不会调用真实第三方模型，不产生真实生成费用，也不会发起支付。演示生成的图片与视频带有可见水印、界面徽标与元数据标识，不代表真实 AI 生成效果。',
  },
  {
    title: '3. 账号与工作空间',
    body: '你应妥善保管账号密码，对账号下的操作负责。发现异常登录时，可在“设置 → 登录设备与会话”下线可疑会话。你注册后自动获得个人工作空间；每个工作空间拥有独立的额度与订阅。当前阶段每位用户最多创建 5 个工作空间。',
  },
  {
    title: '4. 额度与套餐',
    body: '初始体验额度、套餐价格与权益为可配置占位值，不构成定价或长期赠送承诺。额度流水仅追加、不可修改；后续开放生成任务后，任务失败或取消的额度退回规则以届时公布并在页面展示的规则为准。支付、自动续费与退款能力在具备支付资质与正式配置前不会上线。',
  },
  {
    title: '5. 用户行为规范',
    body: '你不得利用本服务生成、上传或传播：冒充他人、诈骗、虚假广告、侵权、色情低俗、暴力恐怖、危害国家安全、侵害未成年人权益或其他违反法律法规的内容；不得规避内容审核、批量注册滥用额度或干扰服务运行。我们有权对违规账号采取限制功能、暂停或终止服务的措施。',
  },
  {
    title: '6. 授权、AI 标识与深度合成',
    body: '使用数字人、视频换人等可能涉及深度合成的功能前，你须确认对相关肖像、声音与文案拥有合法权利或充分授权；当前数字人口播为 Mock 演示，不开放上传真人肖像或声音克隆，你提交任务前须勾选授权确认声明。所有 AI 生成或模拟生成的内容都会带有界面徽标、可见水印与元数据标识，你不得删除、篡改或隐匿。视频换人等敏感能力默认禁用，仅在完成授权、真实内容审核、合规评估与开关确认后才可能开放。',
  },
  {
    title: '7. 知识产权',
    body: '产品的界面设计、品牌标识、文案与代码的知识产权归运营方或相应权利人所有。你上传的素材与输入内容的知识产权归你或原权利人所有；你应确保上传与使用行为不侵犯第三方权利。AI 生成内容及其标识的使用规则将在正式版本中结合适用法律进一步明确。',
  },
  {
    title: '8. 免责与责任限制',
    body: '当前阶段为演示环境，Mock 结果仅用于体验流程，不代表真实模型效果，不得作为对外宣传素材使用。我们会尽力保障服务稳定，但因网络、设备、第三方服务或不可抗力导致的中断，将在法律允许范围内按正式协议约定处理。具体责任限制条款待法务审核后确定。',
  },
  {
    title: '9. 协议变更与联系方式',
    body: '正式上线前，本协议将随功能与法律要求更新，重大变更会通过站内提示等合理方式告知。运营主体、联系方式与投诉渠道待填写。',
  },
] as const;

export default function TermsPage() {
  return (
    <article className="space-y-6">
      <header>
        <p className="text-sm font-medium text-primary">法律文件 · 占位草案</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground md:text-3xl">用户协议</h1>
        <p className="mt-2 text-sm text-muted-foreground">版本：2026-12-draft · 生效日期与正式版本以法务审核后的文本为准</p>
      </header>

      <div className="flex items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3.5 text-sm leading-relaxed text-warning">
        <FileWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          这是占位草案，不构成正式法律文件。上线前请由专业法律顾问结合业务资质、生成式 AI 与深度合成相关监管要求修订，并填写真实运营主体与联系方式。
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
        <Link href="/legal/privacy" className="font-medium text-primary underline-offset-4 hover:underline">
          查看隐私政策（占位）
        </Link>
        <Link href="/help#compliance" className="font-medium text-primary underline-offset-4 hover:underline">
          授权与合规说明
        </Link>
      </footer>
    </article>
  );
}
