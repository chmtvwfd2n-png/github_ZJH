import {
  AVATAR_TOOL_KEY,
  IMAGE_TOOL_KEYS,
  IMAGE_TO_VIDEO_TOOL_KEY,
  REMIX_TOOL_KEY,
  TEXT_TO_VIDEO_TOOL_KEY,
  UPSCALE_TOOL_KEY,
  VIDEO_TO_PROMPT_TOOL_KEY,
  getAvatarRole,
  getAvatarVoice,
  getToolDefinition,
  imageStyleLabel,
  promptFocusLabel,
  promptPurposeLabel,
  remixTransitionLabel,
  videoStyleLabel,
  type JobDto,
  type JobStatus,
} from '@mfaa/contracts';

/** 任务状态徽标样式（与 Badge 组件的 variant 对应） */
export const JOB_STATUS_BADGE_VARIANT: Record<JobStatus, 'secondary' | 'default' | 'success' | 'destructive' | 'outline'> = {
  queued: 'secondary',
  running: 'default',
  succeeded: 'success',
  failed: 'destructive',
  cancelled: 'outline',
};

export function isActiveJobStatus(status: string): boolean {
  return status === 'queued' || status === 'running';
}

export function countActiveJobs(jobs: readonly Pick<JobDto, 'status'>[]): number {
  return jobs.filter((job) => isActiveJobStatus(job.status)).length;
}

/** 将脱敏输入摘要格式化为列表可读文本（不含提示词原文）。 */
export function describeJobInputSummary(job: Pick<JobDto, 'toolKey' | 'inputSummary'>): string {
  const summary = job.inputSummary;
  if (!summary) {
    return '';
  }
  const parts: string[] = [];
  if (job.toolKey === IMAGE_TOOL_KEYS.TEXT_TO_IMAGE) {
    if (typeof summary.aspectRatio === 'string') {
      parts.push(summary.aspectRatio);
    }
    if (typeof summary.style === 'string') {
      parts.push(imageStyleLabel(summary.style));
    }
    if (typeof summary.count === 'number') {
      parts.push(`${summary.count} 张`);
    }
    if (typeof summary.promptLength === 'number') {
      parts.push(`提示词 ${summary.promptLength} 字`);
    }
    return parts.join(' · ');
  }
  if (job.toolKey === IMAGE_TOOL_KEYS.IMAGE_TO_IMAGE) {
    if (typeof summary.style === 'string') {
      parts.push(imageStyleLabel(summary.style));
    }
    if (typeof summary.strength === 'number') {
      parts.push(`重绘强度 ${summary.strength}`);
    }
    if (typeof summary.promptLength === 'number') {
      parts.push(`提示词 ${summary.promptLength} 字`);
    }
    return parts.join(' · ');
  }
  if (job.toolKey === AVATAR_TOOL_KEY) {
    const role = typeof summary.roleId === 'string' ? getAvatarRole(summary.roleId) : undefined;
    const voice = typeof summary.voiceId === 'string' ? getAvatarVoice(summary.voiceId) : undefined;
    if (role) {
      parts.push(role.name);
    }
    if (voice) {
      parts.push(voice.name);
    }
    if (typeof summary.speed === 'number') {
      parts.push(`语速 ${summary.speed}×`);
    }
    if (typeof summary.scriptLength === 'number') {
      parts.push(`文案 ${summary.scriptLength} 字`);
    }
    return parts.join(' · ');
  }
  if (job.toolKey === TEXT_TO_VIDEO_TOOL_KEY) {
    if (typeof summary.style === 'string') {
      parts.push(videoStyleLabel(summary.style));
    }
    if (typeof summary.aspectRatio === 'string') {
      parts.push(summary.aspectRatio);
    }
    if (typeof summary.durationSeconds === 'number') {
      parts.push(`${summary.durationSeconds} 秒`);
    }
    if (typeof summary.promptLength === 'number') {
      parts.push(`提示词 ${summary.promptLength} 字`);
    }
    if (summary.hasCaption === true) {
      parts.push('含字幕');
    }
    return parts.join(' · ');
  }
  if (job.toolKey === IMAGE_TO_VIDEO_TOOL_KEY) {
    if (typeof summary.style === 'string') {
      parts.push(videoStyleLabel(summary.style));
    }
    if (typeof summary.aspectRatio === 'string') {
      parts.push(summary.aspectRatio);
    }
    if (typeof summary.durationSeconds === 'number') {
      parts.push(`${summary.durationSeconds} 秒`);
    }
    if (typeof summary.motion === 'number') {
      parts.push(`运动幅度 ${summary.motion}`);
    }
    if (typeof summary.promptLength === 'number') {
      parts.push(`提示词 ${summary.promptLength} 字`);
    }
    if (summary.hasCaption === true) {
      parts.push('含字幕');
    }
    return parts.join(' · ');
  }
  if (job.toolKey === UPSCALE_TOOL_KEY) {
    if (typeof summary.factor === 'number') {
      parts.push(`放大 ${summary.factor}×`);
    }
    if (typeof summary.sharpen === 'number') {
      parts.push(summary.sharpen > 0 ? `锐化 ${summary.sharpen}` : '不锐化');
    }
    return parts.join(' · ');
  }
  if (job.toolKey === VIDEO_TO_PROMPT_TOOL_KEY) {
    if (typeof summary.purpose === 'string') {
      parts.push(promptPurposeLabel(summary.purpose));
    }
    if (typeof summary.focus === 'string') {
      parts.push(promptFocusLabel(summary.focus));
    }
    return parts.join(' · ');
  }
  if (job.toolKey === REMIX_TOOL_KEY) {
    if (typeof summary.assetCount === 'number') {
      parts.push(`${summary.assetCount} 个素材`);
    }
    if (typeof summary.aspectRatio === 'string') {
      parts.push(summary.aspectRatio);
    }
    if (typeof summary.durationSeconds === 'number') {
      parts.push(`${summary.durationSeconds} 秒`);
    }
    if (typeof summary.transition === 'string') {
      parts.push(remixTransitionLabel(summary.transition));
    }
    if (summary.hasCaption === true) {
      parts.push('含字幕');
    }
    return parts.join(' · ');
  }
  if (typeof summary.textLength === 'number') {
    return `模拟任务 · 文本 ${summary.textLength} 字`;
  }
  return '';
}

/** 任务所属工具的图标名（未在工具目录中的内部工具使用 list-checks 兜底）。 */
export function toolIconName(toolKey: string): string {
  return getToolDefinition(toolKey)?.icon ?? 'list-checks';
}

/**
 * 生成“再次创作”链接：跳转到来源工具页并通过 fromJob 参数载入原始输入进行预填。
 * 无法确定来源工具或来源任务时返回 null。
 */
export function buildRecreationHref(toolKey: string | null | undefined, sourceJobId: string | null | undefined): string | null {
  if (!toolKey || !sourceJobId) {
    return null;
  }
  const route =
    getToolDefinition(toolKey)?.route ??
    (toolKey === IMAGE_TOOL_KEYS.TEXT_TO_IMAGE
      ? '/app/text-to-image'
      : toolKey === IMAGE_TOOL_KEYS.IMAGE_TO_IMAGE
        ? '/app/image-to-image'
        : null);
  if (!route) {
    return null;
  }
  return `${route}?fromJob=${encodeURIComponent(sourceJobId)}`;
}
