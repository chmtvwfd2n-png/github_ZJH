import { TOOL_CATALOG, type ToolDefinition } from '@mfaa/contracts';

export const SIDEBAR_TOOLS: readonly ToolDefinition[] = TOOL_CATALOG.filter((tool) => tool.inSidebar);

export interface SimpleNavItem {
  href: string;
  label: string;
  icon: string;
  hint?: string;
}

/** 资产与记录：素材库、作品库、任务中心均已可用（阶段二 / 阶段五）。 */
export const ASSET_NAV: readonly SimpleNavItem[] = [
  { href: '/app/assets', label: '素材库', icon: 'layers' },
  { href: '/app/works', label: '作品库', icon: 'folder-heart' },
  { href: '/app/jobs', label: '任务中心', icon: 'list-checks' },
];

export const UTILITY_NAV: readonly SimpleNavItem[] = [
  { href: '/app/plans', label: '额度与套餐', icon: 'wallet' },
  { href: '/app/settings', label: '设置', icon: 'settings' },
  { href: '/help', label: '帮助中心', icon: 'help' },
];

export const MOBILE_BOTTOM_NAV: readonly SimpleNavItem[] = [
  { href: '/app', label: '首页', icon: 'home' },
  { href: '/app/assets', label: '素材', icon: 'layers' },
  { href: '/app/works', label: '作品', icon: 'folder-heart' },
  { href: '/app/me', label: '我的', icon: 'user' },
];

const STATIC_PAGE_LABELS: Record<string, string> = {
  '/app': '创作中心',
  '/app/settings': '设置',
  '/app/plans': '额度与套餐',
  '/app/me': '我的',
  '/app/assets': '素材库',
  '/app/works': '作品库',
  '/app/jobs': '任务中心',
};

export function getPageLabel(pathname: string): string {
  const staticLabel = STATIC_PAGE_LABELS[pathname];
  if (staticLabel) {
    return staticLabel;
  }
  const tool = TOOL_CATALOG.find((item) => item.route === pathname);
  if (tool) {
    return tool.name;
  }
  return '创作中心';
}
