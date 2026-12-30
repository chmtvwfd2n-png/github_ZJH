export const TOOL_AVAILABILITY = ['available', 'planned', 'coming_soon', 'gated'] as const;
export type ToolAvailability = (typeof TOOL_AVAILABILITY)[number];

export type ToolCategory = 'digital_human' | 'image' | 'video';

export interface ToolDefinition {
  key: string;
  name: string;
  description: string;
  category: ToolCategory;
  categoryLabel: string;
  route: string;
  /** 对应 apps/web 中的 lucide 图标名 */
  icon: string;
  availability: ToolAvailability;
  availabilityNote: string;
  /** 是否进入“快捷创作”卡片与手机核心入口 */
  featured?: boolean;
  /** 是否在“AI 工具矩阵/手机双列网格”中展示 */
  inToolMatrix: boolean;
  /** 是否出现在左侧“AI 工具”导航 */
  inSidebar: boolean;
}

/**
 * 工具目录（单一事实来源）。
 * 每实现一个工具只更新对应条目的 availability 与说明。
 * 阶段四至七：文生图、图生图、数字人口播、文生视频、图生视频、高清修复、视频反推提示词、混剪为“可用（模拟演示）”——结果是程序合成的演示图片/视频或结构化文本模板，带“演示生成/演示结果”水印与元数据；
 * 其余 AI 工具（视频换人需授权）仍为“即将开放/需授权”，不提供提交入口。
 */
export const TOOL_CATALOG = [
  {
    key: 'avatar',
    name: '数字人',
    description: '选择预设演示形象与演示音色，输入口播文案与语速，生成口播视频（当前为模拟演示，不含真实语音与口型）。',
    category: 'digital_human',
    categoryLabel: '数字人',
    route: '/app/avatar',
    icon: 'user-round',
    availability: 'available',
    availabilityNote: '可用（模拟演示）：使用平台预设演示形象与演示音色合成示例视频，不含真实口播语音与真实数字人，带“演示结果”水印与元数据。',
    featured: true,
    inToolMatrix: true,
    inSidebar: true,
  },
  {
    key: 'video-swap',
    name: '视频换人',
    description: '替换视频中的人物形象。涉及敏感深度合成，默认禁用，需授权、内容审核与合规开关。',
    category: 'video',
    categoryLabel: '视频',
    route: '/app/video-swap',
    icon: 'repeat-2',
    availability: 'gated',
    availabilityNote: '涉及敏感深度合成，暂不开放；需完成授权、内容审核与合规评估。',
    featured: true,
    inToolMatrix: true,
    inSidebar: true,
  },
  {
    key: 'text-to-image',
    name: '文生图',
    description: '输入提示词，选择画面比例与风格，生成营销配图、海报与社媒素材（当前为模拟演示）。',
    category: 'image',
    categoryLabel: '图片',
    route: '/app/text-to-image',
    icon: 'image',
    availability: 'available',
    availabilityNote: '可用（模拟演示）：结果为程序合成的演示图片，带“演示生成”水印与元数据，不代表真实 AI 生成效果。',
    featured: true,
    inToolMatrix: true,
    inSidebar: true,
  },
  {
    key: 'image-to-image',
    name: '图生图',
    description: '上传参考图，按提示词与重绘强度生成新的营销图片（当前为模拟演示）。',
    category: 'image',
    categoryLabel: '图片',
    route: '/app/image-to-image',
    icon: 'images',
    availability: 'available',
    availabilityNote: '可用（模拟演示）：基于参考图合成演示图片，带“演示生成”水印与元数据，不代表真实 AI 生成效果。',
    featured: true,
    inToolMatrix: true,
    inSidebar: true,
  },
  {
    key: 'text-to-video',
    name: '文生视频',
    description: '输入画面描述，选择风格、比例与时长，生成营销短视频（当前为模拟演示）。',
    category: 'video',
    categoryLabel: '视频',
    route: '/app/text-to-video',
    icon: 'clapperboard',
    availability: 'available',
    availabilityNote: '可用（模拟演示）：结果为本地程序合成的演示视频（动态图形与文字排版示意），带“演示结果”水印与元数据，不代表真实 AI 生成效果。',
    inToolMatrix: true,
    inSidebar: true,
  },
  {
    key: 'image-to-video',
    name: '图生视频',
    description: '上传参考图，设置运动幅度、字幕与时长，让静态图片动起来生成营销短视频（当前为模拟演示）。',
    category: 'video',
    categoryLabel: '视频',
    route: '/app/image-to-video',
    icon: 'film',
    availability: 'available',
    availabilityNote: '可用（模拟演示）：基于参考图合成带镜头缩放/平移运动、色调叠加与文字排版示意的演示视频，带“演示结果”水印与元数据，不代表真实 AI 生成效果。',
    inToolMatrix: true,
    inSidebar: true,
  },
  {
    key: 'video-to-prompt',
    name: '视频反推提示词',
    description: '选择视频素材与复用目标/分析重点，生成结构化的提示词模板与拆解卡片（当前为模拟演示，不解析视频内容）。',
    category: 'video',
    categoryLabel: '视频',
    route: '/app/video-to-prompt',
    icon: 'scan-text',
    availability: 'available',
    availabilityNote: '可用（模拟演示）：不解析视频画面、音频或字幕内容，仅根据文件信息与所选选项生成确定性的结构化提示词模板与结果卡片（带“演示结果”水印与元数据）。',
    inToolMatrix: true,
    inSidebar: true,
  },
  {
    key: 'upscale',
    name: '高清修复',
    description: '选择图片素材，按 2× / 4× 放大并可选锐化，提升分辨率与清晰度（当前为模拟演示，本地放大非 AI 超分）。',
    category: 'image',
    categoryLabel: '图片',
    route: '/app/upscale',
    icon: 'sparkles',
    availability: 'available',
    availabilityNote: '可用（模拟演示）：由本地程序使用 Lanczos3 重采样放大并可选锐化（带“演示生成”水印与元数据），不是 AI 超分，不会补出真实细节。',
    inToolMatrix: true,
    inSidebar: true,
  },
  {
    key: 'remix',
    name: '混剪',
    description: '选择多个图片与视频素材，按顺序设置比例、时长与转场，快速组合成营销短视频（当前为模拟演示）。',
    category: 'video',
    categoryLabel: '视频',
    route: '/app/remix',
    icon: 'layers',
    availability: 'available',
    availabilityNote: '可用（模拟演示）：把 2–6 个图片/视频素材按顺序合成为演示视频（图片素材做镜头缩放/平移示意，视频素材仅显示占位卡、不解析画面），带“演示结果”水印与元数据，无音轨，不代表真实剪辑成片。',
    inToolMatrix: true,
    inSidebar: true,
  },
] as const satisfies readonly ToolDefinition[];

export type ToolKey = (typeof TOOL_CATALOG)[number]['key'];

export const TOOL_KEYS = TOOL_CATALOG.map((tool) => tool.key) as [ToolKey, ...ToolKey[]];

export function getToolDefinition(key: string): ToolDefinition | undefined {
  return TOOL_CATALOG.find((tool) => tool.key === key);
}

export function availabilityLabel(availability: ToolAvailability): string {
  switch (availability) {
    case 'available':
      return '可用';
    case 'planned':
      return '即将开放';
    case 'coming_soon':
      return '即将开放';
    case 'gated':
      return '即将开放 · 需授权';
  }
}
