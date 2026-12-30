import {
  AVATAR_TOOL_KEY,
  IMAGE_STRENGTH_DEFAULT,
  IMAGE_STRENGTH_MAX,
  IMAGE_STRENGTH_MIN,
  IMAGE_TOOL_KEYS,
  IMAGE_TO_VIDEO_TOOL_KEY,
  REMIX_TOOL_KEY,
  TEXT_TO_VIDEO_TOOL_KEY,
  UPSCALE_TOOL_KEY,
  VIDEO_TO_PROMPT_TOOL_KEY,
  type JobDetailDto,
} from '@mfaa/contracts';

/** 将重绘强度限制在合法范围并保留两位小数。 */
export function clampStrength(raw: number): number {
  if (!Number.isFinite(raw)) {
    return IMAGE_STRENGTH_DEFAULT;
  }
  const clamped = Math.min(IMAGE_STRENGTH_MAX, Math.max(IMAGE_STRENGTH_MIN, raw));
  return Math.round(clamped * 100) / 100;
}

const MIME_EXTENSION: Record<string, string> = {
  'image/png': 'png',
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

export function toolDisplayName(toolKey: string): string {
  if (toolKey === IMAGE_TOOL_KEYS.TEXT_TO_IMAGE) {
    return '文生图';
  }
  if (toolKey === IMAGE_TOOL_KEYS.IMAGE_TO_IMAGE) {
    return '图生图';
  }
  if (toolKey === AVATAR_TOOL_KEY) {
    return '数字人';
  }
  if (toolKey === TEXT_TO_VIDEO_TOOL_KEY) {
    return '文生视频';
  }
  if (toolKey === IMAGE_TO_VIDEO_TOOL_KEY) {
    return '图生视频';
  }
  if (toolKey === UPSCALE_TOOL_KEY) {
    return '高清修复';
  }
  if (toolKey === VIDEO_TO_PROMPT_TOOL_KEY) {
    return '视频反推提示词';
  }
  if (toolKey === REMIX_TOOL_KEY) {
    return '混剪';
  }
  return '生成结果';
}

/** 下载文件名的前端兜底（实际下载由服务端签名地址的 Content-Disposition 决定）。 */
export function buildResultDownloadName(toolKey: string, jobId: string, sortIndex: number, mimeType: string): string {
  const ext = MIME_EXTENSION[mimeType] ?? 'bin';
  return `${toolDisplayName(toolKey)}-演示-${jobId.slice(0, 8)}-${sortIndex + 1}.${ext}`;
}

/** 从任务详情中取回提示词（仅任务所属成员可见），用于“复制提示词”与“重新生成”。 */
export function promptFromJobDetail(detail: JobDetailDto | null | undefined): string {
  const input = detail?.input as { prompt?: unknown } | null | undefined;
  return typeof input?.prompt === 'string' ? input.prompt : '';
}

/**
 * 从任务详情中取回可复制的文案（仅任务所属成员可见）：
 * 文生图 / 图生图 / 文生视频 / 图生视频为提示词 prompt；数字人口播为口播文案 script；混剪为画面字幕 caption；
 * 视频反推提示词等输入中没有文案的工具可使用 fallbackText（例如结果的 textContent 反推模板）；都没有时返回空字符串。
 */
export function copyTextFromJobDetail(detail: JobDetailDto | null | undefined, fallbackText = ''): string {
  const input = detail?.input as { script?: unknown; prompt?: unknown; caption?: unknown } | null | undefined;
  let text = '';
  if (detail?.toolKey === AVATAR_TOOL_KEY) {
    text = typeof input?.script === 'string' ? input.script : '';
  } else if (detail?.toolKey === REMIX_TOOL_KEY) {
    text = typeof input?.caption === 'string' ? input.caption : '';
  } else {
    text = typeof input?.prompt === 'string' ? input.prompt : '';
  }
  return text || fallbackText;
}

/** 复制按钮与提示文案：数字人复制口播文案，混剪复制字幕，图片/视频工具复制提示词。 */
export function copyButtonLabel(toolKey: string): string {
  if (toolKey === AVATAR_TOOL_KEY) {
    return '复制口播文案';
  }
  if (toolKey === REMIX_TOOL_KEY) {
    return '复制字幕';
  }
  return '复制提示词';
}

/** 结果是否为视频（用于结果面板 / 预览弹窗 / 作品详情选择 video 或 img 渲染）。 */
export function isVideoResult(result: { mimeType?: string | null; resultType?: string | null } | null | undefined): boolean {
  return result?.resultType === 'VIDEO' || Boolean(result?.mimeType?.startsWith('video/'));
}

/** 图生图参考图选择结果是否可用于提交。 */
export function isSelectableReference(asset: { kind?: string } | null | undefined): boolean {
  return asset?.kind === 'IMAGE';
}
