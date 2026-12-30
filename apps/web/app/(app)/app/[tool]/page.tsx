import { availabilityLabel, getToolDefinition } from '@mfaa/contracts';
import { notFound } from 'next/navigation';

import { ComingSoon } from '@/components/tools/coming-soon';
import { availabilityVariant } from '@/lib/availability';

/**
 * 工具说明页（[tool] 动态路由）：
 * 文生图 / 图生图 / 数字人 / 文生视频 / 图生视频 / 高清修复 / 视频反推提示词 / 混剪 / 素材库 / 作品库 / 任务中心已有独立页面（静态路由优先），
 * 其余尚未开放或需授权的 AI 工具在此展示“即将开放 / 需授权”说明。
 */
export default async function ToolComingSoonPage({ params }: { params: Promise<{ tool: string }> }) {
  const { tool: key } = await params;

  const tool = getToolDefinition(key);
  if (!tool) {
    notFound();
  }

  return (
    <ComingSoon
      title={tool.name}
      description={tool.description}
      icon={tool.icon}
      badge={availabilityLabel(tool.availability)}
      badgeVariant={availabilityVariant(tool.availability)}
      note={tool.availabilityNote}
      category={tool.categoryLabel}
      gated={tool.availability === 'gated'}
    />
  );
}
