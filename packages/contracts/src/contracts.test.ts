import { describe, expect, it } from 'vitest';

import {
  AVATARS,
  AVATAR_ASPECT_RATIOS,
  AVATAR_CONSENT_CLAUSES,
  AVATAR_CONSENT_STATEMENT,
  AVATAR_CONSENT_TYPE,
  AVATAR_COST_PER_100_CHARS,
  AVATAR_ROLES,
  AVATAR_SCRIPT_MAX_LENGTH,
  AVATAR_VOICES,
  accountDeleteSchema,
  avatarAspectRatioSize,
  avatarCostForScript,
  avatarDurationSeconds,
  avatarEstimatedDurationMs,
  avatarInputSchema,
  avatarScriptLength,
  availabilityLabel,
  getAvatarRole,
  getAvatarVoice,
  getToolDefinition,
  imageAspectRatioSize,
  imageToImageInputSchema,
  imageToVideoCost,
  imageToVideoInputSchema,
  IMAGE_TO_VIDEO_COST_PER_SECOND,
  IMAGE_TO_VIDEO_TOOL_KEY,
  isTerminalJobStatus,
  jobCreateSchema,
  jobListQuerySchema,
  jobResultSaveSchema,
  jobStatusLabel,
  JOB_STATUS_LABELS,
  loginSchema,
  profileUpdateSchema,
  PROMPT_FOCUSES,
  PROMPT_PURPOSES,
  promptFocusLabel,
  promptPurposeLabel,
  registerSchema,
  REMIX_COST_PER_SECOND,
  REMIX_DURATION_OPTIONS,
  REMIX_MAX_ASSETS,
  REMIX_MIN_ASSETS,
  REMIX_TOOL_KEY,
  REMIX_TRANSITIONS,
  remixCost,
  remixInputSchema,
  remixTransitionLabel,
  splitRemixFrames,
  VIDEO_TO_PROMPT_COST,
  VIDEO_TO_PROMPT_TOOL_KEY,
  videoToPromptInputSchema,
  textToImageInputSchema,
  textToVideoCost,
  textToVideoInputSchema,
  TEXT_TO_VIDEO_COST_PER_SECOND,
  TEXT_TO_VIDEO_TOOL_KEY,
  TOOL_CATALOG,
  UPSCALE_COST_2X,
  UPSCALE_COST_4X,
  UPSCALE_FACTORS,
  UPSCALE_SHARPEN_DEFAULT,
  UPSCALE_TOOL_KEY,
  upscaleCost,
  upscaleInputSchema,
  upscaleTargetSize,
  VIDEO_ASPECT_RATIOS,
  VIDEO_CAPTION_MAX_LENGTH,
  VIDEO_DURATION_OPTIONS,
  VIDEO_PROMPT_MAX_LENGTH,
  VIDEO_STYLES,
  VIDEO_MOTION_DEFAULT,
  VIDEO_MOTION_MAX,
  VIDEO_MOTION_MIN,
  getVideoStyle,
  videoAspectRatioLabel,
  videoAspectRatioSize,
  videoStyleLabel,
  workListQuerySchema,
  workUpdateSchema,
} from './index';

describe('认证与资料契约', () => {
  it('注册时规范化邮箱并拒绝弱密码', () => {
    const parsed = registerSchema.parse({
      email: '  Demo@Example.COM ',
      password: 'abc12345',
      nickname: '  小艾  ',
    });
    expect(parsed.email).toBe('demo@example.com');
    expect(parsed.nickname).toBe('小艾');

    const weak = registerSchema.safeParse({ email: 'a@b.com', password: '12345678', nickname: '用户' });
    expect(weak.success).toBe(false);
  });

  it('登录密码不做强度校验但必须非空', () => {
    expect(loginSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 'x' }).success).toBe(true);
  });

  it('资料更新至少修改一项，且头像只能使用预设值', () => {
    expect(profileUpdateSchema.safeParse({}).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ avatarKey: AVATARS[0].key }).success).toBe(true);
    expect(profileUpdateSchema.safeParse({ avatarKey: 'not-exist' }).success).toBe(false);
  });

  it('注销账户需要输入确认文本', () => {
    expect(accountDeleteSchema.safeParse({ password: 'x', confirm: '注销' }).success).toBe(false);
    expect(accountDeleteSchema.safeParse({ password: 'x', confirm: '注销账户' }).success).toBe(true);
  });
});

describe('工具目录契约', () => {
  it('阶段七开放文生图、图生图、数字人口播、文生视频、图生视频、高清修复、视频反推提示词与混剪（模拟演示），其余 AI 工具仍未开放', () => {
    const available: string[] = TOOL_CATALOG.filter((tool) => tool.availability === 'available').map((tool) => tool.key);
    expect(available.sort()).toEqual([
      'avatar',
      'image-to-image',
      'image-to-video',
      'remix',
      'text-to-image',
      'text-to-video',
      'upscale',
      'video-to-prompt',
    ]);
    expect(getToolDefinition('avatar')).toMatchObject({ route: '/app/avatar', category: 'digital_human' });
    expect(getToolDefinition('avatar')?.availabilityNote).toContain('模拟演示');
    expect(getToolDefinition('text-to-video')).toMatchObject({ route: '/app/text-to-video', category: 'video' });
    expect(getToolDefinition('text-to-video')?.availabilityNote).toContain('模拟演示');
    expect(getToolDefinition('image-to-video')).toMatchObject({ route: '/app/image-to-video', category: 'video' });
    expect(getToolDefinition('image-to-video')?.availabilityNote).toContain('模拟演示');
    expect(getToolDefinition('upscale')).toMatchObject({ route: '/app/upscale', category: 'image' });
    expect(getToolDefinition('upscale')?.availabilityNote).toContain('模拟演示');
    expect(getToolDefinition('upscale')?.availabilityNote).toContain('不是 AI 超分');
    expect(getToolDefinition('video-to-prompt')).toMatchObject({ route: '/app/video-to-prompt', category: 'video' });
    expect(getToolDefinition('video-to-prompt')?.availabilityNote).toContain('不解析视频画面');
    expect(getToolDefinition('remix')).toMatchObject({ route: '/app/remix', category: 'video', availability: 'available', inSidebar: true });
    expect(getToolDefinition('remix')?.availabilityNote).toContain('模拟演示');
    expect(getToolDefinition('remix')?.availabilityNote).toContain('不解析画面');
  });

  it('视频换人属于需授权（默认不开放）', () => {
    expect(getToolDefinition('video-swap')?.availability).toBe('gated');
    expect(availabilityLabel('gated')).toContain('需授权');
  });
});

describe('任务契约', () => {
  it('任务状态标签与终态判断一致', () => {
    expect(JOB_STATUS_LABELS.queued).toBe('排队中');
    expect(jobStatusLabel('succeeded')).toBe('已完成');
    expect(isTerminalJobStatus('succeeded')).toBe(true);
    expect(isTerminalJobStatus('failed')).toBe(true);
    expect(isTerminalJobStatus('cancelled')).toBe(true);
    expect(isTerminalJobStatus('queued')).toBe(false);
    expect(isTerminalJobStatus('running')).toBe(false);
  });

  it('创建任务要求有效的 clientRequestId 与非空工具标识', () => {
    expect(jobCreateSchema.safeParse({ toolKey: 'mock.echo', input: {}, clientRequestId: 'not-a-uuid' }).success).toBe(false);
    expect(
      jobCreateSchema.safeParse({ toolKey: '  ', input: {}, clientRequestId: crypto.randomUUID() }).success,
    ).toBe(false);
    const ok = jobCreateSchema.safeParse({ toolKey: 'mock.echo', input: { text: 'hi' }, clientRequestId: crypto.randomUUID() });
    expect(ok.success).toBe(true);
  });

  it('任务列表查询提供默认分页与筛选值', () => {
    const parsed = jobListQuerySchema.parse({});
    expect(parsed).toEqual({ status: 'all', limit: 20 });
    expect(jobListQuerySchema.safeParse({ status: 'bogus' }).success).toBe(false);
    expect(jobListQuerySchema.safeParse({ status: 'active', limit: '51' }).success).toBe(false);
  });

  it('重新生成可携带 retryOfJobId，且必须是有效 UUID', () => {
    const clientRequestId = crypto.randomUUID();
    expect(jobCreateSchema.safeParse({ toolKey: 'text-to-image', input: {}, clientRequestId, retryOfJobId: 'bad' }).success).toBe(false);
    expect(
      jobCreateSchema.safeParse({ toolKey: 'text-to-image', input: {}, clientRequestId, retryOfJobId: crypto.randomUUID() }).success,
    ).toBe(true);
  });

  it('结果保存目标只能为 ASSET / WORK，且自动去重', () => {
    expect(jobResultSaveSchema.safeParse({ targets: [] }).success).toBe(false);
    expect(jobResultSaveSchema.safeParse({ targets: ['OTHER'] }).success).toBe(false);
    expect(jobResultSaveSchema.parse({ targets: ['ASSET', 'ASSET'] })).toEqual({ targets: ['ASSET'] });
    expect(jobResultSaveSchema.parse({ targets: ['ASSET', 'WORK'] })).toEqual({ targets: ['ASSET', 'WORK'] });
  });
});

describe('图片工具输入契约', () => {
  it('文生图：校验提示词、比例、风格与生成数量', () => {
    const ok = textToImageInputSchema.safeParse({ prompt: '  春季新品海报  ', aspectRatio: '3:4', style: 'poster', count: 2 });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.prompt).toBe('春季新品海报');
    }
    expect(textToImageInputSchema.safeParse({ prompt: ' ', aspectRatio: '1:1', style: 'poster', count: 1 }).success).toBe(false);
    expect(textToImageInputSchema.safeParse({ prompt: 'x', aspectRatio: '2:1', style: 'poster', count: 1 }).success).toBe(false);
    expect(textToImageInputSchema.safeParse({ prompt: 'x', aspectRatio: '1:1', style: 'unknown', count: 1 }).success).toBe(false);
    expect(textToImageInputSchema.safeParse({ prompt: 'x', aspectRatio: '1:1', style: 'poster', count: 5 }).success).toBe(false);
    expect(textToImageInputSchema.safeParse({ prompt: 'x', aspectRatio: '1:1', style: 'poster', count: 1, extra: true }).success).toBe(false);
    expect(textToImageInputSchema.safeParse({ prompt: 'x'.repeat(501), aspectRatio: '1:1', style: 'poster', count: 1 }).success).toBe(false);
  });

  it('图生图：需要参考图 UUID 与合法的重绘强度', () => {
    const base = { assetId: crypto.randomUUID(), prompt: '换成国潮风格', strength: 0.6, style: 'guochao' };
    expect(imageToImageInputSchema.safeParse(base).success).toBe(true);
    expect(imageToImageInputSchema.safeParse({ ...base, assetId: 'not-a-uuid' }).success).toBe(false);
    expect(imageToImageInputSchema.safeParse({ ...base, strength: 0 }).success).toBe(false);
    expect(imageToImageInputSchema.safeParse({ ...base, strength: 1.2 }).success).toBe(false);
    expect(imageToImageInputSchema.safeParse({ ...base, prompt: '' }).success).toBe(false);
  });

  it('画面比例对应确定的输出尺寸', () => {
    expect(imageAspectRatioSize('1:1')).toEqual({ width: 1024, height: 1024 });
    expect(imageAspectRatioSize('16:9')).toEqual({ width: 1280, height: 720 });
    expect(imageAspectRatioSize('unknown')).toEqual({ width: 1024, height: 1024 });
  });
});

describe('数字人工具输入契约', () => {
  const base = {
    roleId: 'xiaoya',
    voiceId: 'warm-female',
    script: '春季新品上市，限时优惠进行中。',
    speed: 1,
    aspectRatio: '9:16',
    consentConfirmed: true,
  };

  it('校验形象、音色、文案长度、语速、比例与授权确认', () => {
    const ok = avatarInputSchema.safeParse({ ...base, script: '  春季新品上市  ' });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.script).toBe('春季新品上市');
    }
    // 未勾选授权确认（缺失或 false）一律拒绝
    const { consentConfirmed: _omitted, ...withoutConsent } = base;
    expect(avatarInputSchema.safeParse(withoutConsent).success).toBe(false);
    expect(avatarInputSchema.safeParse({ ...base, consentConfirmed: false }).success).toBe(false);
    expect(avatarInputSchema.safeParse({ ...base, roleId: 'unknown' }).success).toBe(false);
    expect(avatarInputSchema.safeParse({ ...base, voiceId: 'unknown' }).success).toBe(false);
    expect(avatarInputSchema.safeParse({ ...base, aspectRatio: '1:1' }).success).toBe(false);
    expect(avatarInputSchema.safeParse({ ...base, script: '   ' }).success).toBe(false);
    expect(avatarInputSchema.safeParse({ ...base, script: '字'.repeat(AVATAR_SCRIPT_MAX_LENGTH + 1) }).success).toBe(false);
    expect(avatarInputSchema.safeParse({ ...base, speed: 0.5 }).success).toBe(false);
    expect(avatarInputSchema.safeParse({ ...base, speed: 1.6 }).success).toBe(false);
    expect(avatarInputSchema.safeParse({ ...base, speed: 1.5 }).success).toBe(true);
    expect(avatarInputSchema.safeParse({ ...base, extra: true }).success).toBe(false);
  });

  it('按文案长度计价（15 点 / 100 字，不足 100 字按 100 字计）', () => {
    expect(AVATAR_COST_PER_100_CHARS).toBe(15);
    expect(avatarCostForScript('一二三')).toBe(15);
    expect(avatarCostForScript('字'.repeat(100))).toBe(15);
    expect(avatarCostForScript('字'.repeat(101))).toBe(30);
    expect(avatarCostForScript('字'.repeat(250))).toBe(45);
    expect(avatarScriptLength('  一二三  ')).toBe(3);
  });

  it('演示视频时长按文案长度与语速估算并限制在 4–12 秒', () => {
    expect(avatarDurationSeconds('一二三', 1)).toBe(4);
    expect(avatarDurationSeconds('字'.repeat(30), 1)).toBe(6);
    expect(avatarDurationSeconds('字'.repeat(30), 1.5)).toBe(4);
    expect(avatarDurationSeconds('字'.repeat(200), 1)).toBe(12);
    expect(avatarDurationSeconds('字'.repeat(60), 0.8)).toBe(12);
    expect(avatarEstimatedDurationMs('字'.repeat(30), 1)).toBe(6000);
  });

  it('预设形象/音色/比例与授权声明可供前后端共同引用', () => {
    expect(AVATAR_ROLES.map((role) => role.id)).toContain('xiaoya');
    expect(getAvatarRole('xiaoya')?.name).toBe('小雅');
    expect(getAvatarRole('nobody')).toBeUndefined();
    expect(AVATAR_VOICES.map((voice) => voice.id)).toContain('warm-female');
    expect(getAvatarVoice('warm-female')?.name).toBe('温和女声');
    expect(AVATAR_ASPECT_RATIOS.map((item) => item.value)).toEqual(['9:16', '16:9']);
    expect(avatarAspectRatioSize('16:9')).toEqual({ width: 960, height: 540 });
    expect(avatarAspectRatioSize('unknown')).toEqual({ width: 540, height: 960 });
    expect(AVATAR_CONSENT_TYPE).toBe('AVATAR_DIGITAL_HUMAN_AUTHORIZATION');
    expect(AVATAR_CONSENT_CLAUSES.length).toBeGreaterThanOrEqual(3);
    expect(AVATAR_CONSENT_STATEMENT).toContain('预设演示形象');
    expect(AVATAR_CONSENT_STATEMENT).toContain('Mock 演示视频');
  });
});

describe('文生视频工具输入契约', () => {
  const base = { prompt: '春季新品上市，主播手持产品展示细节', style: 'product', aspectRatio: '9:16', durationSeconds: 6 };

  it('校验画面描述、可选字幕、风格、比例与时长档位', () => {
    const ok = textToVideoInputSchema.safeParse({ ...base, prompt: '  春季新品上市  ', caption: '  限时优惠进行中  ' });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.prompt).toBe('春季新品上市');
      expect(ok.data.caption).toBe('限时优惠进行中');
    }
    expect(textToVideoInputSchema.safeParse(base).success).toBe(true);
    expect(textToVideoInputSchema.safeParse({ ...base, prompt: '   ' }).success).toBe(false);
    expect(textToVideoInputSchema.safeParse({ ...base, prompt: '字'.repeat(VIDEO_PROMPT_MAX_LENGTH + 1) }).success).toBe(false);
    expect(textToVideoInputSchema.safeParse({ ...base, caption: '字'.repeat(VIDEO_CAPTION_MAX_LENGTH + 1) }).success).toBe(false);
    expect(textToVideoInputSchema.safeParse({ ...base, style: 'unknown' }).success).toBe(false);
    expect(textToVideoInputSchema.safeParse({ ...base, aspectRatio: '4:3' }).success).toBe(false);
    expect(textToVideoInputSchema.safeParse({ ...base, durationSeconds: 5 }).success).toBe(false);
    expect(textToVideoInputSchema.safeParse({ ...base, durationSeconds: 10 }).success).toBe(false);
    expect(textToVideoInputSchema.safeParse({ ...base, durationSeconds: '6' }).success).toBe(false);
    expect(textToVideoInputSchema.safeParse({ ...base, durationSeconds: 4 }).success).toBe(true);
    expect(textToVideoInputSchema.safeParse({ ...base, durationSeconds: 8 }).success).toBe(true);
    expect(textToVideoInputSchema.safeParse({ ...base, extra: true }).success).toBe(false);
  });

  it('按秒计价（10 点/秒）并给出风格与比例选项', () => {
    expect(TEXT_TO_VIDEO_COST_PER_SECOND).toBe(10);
    expect(textToVideoCost(4)).toBe(40);
    expect(textToVideoCost(6)).toBe(60);
    expect(textToVideoCost(8)).toBe(80);
    expect(VIDEO_DURATION_OPTIONS).toEqual([4, 6, 8]);
    expect(VIDEO_ASPECT_RATIOS.map((item) => item.value)).toEqual(['9:16', '16:9', '1:1']);
    expect(VIDEO_STYLES.map((item) => item.value)).toContain('product');
    expect(videoStyleLabel('product')).toBe('产品展示');
    expect(videoStyleLabel('unknown')).toBe('产品展示');
    expect(getVideoStyle('tech')?.colors.to).toBe('#0284C7');
    expect(videoAspectRatioSize('9:16')).toEqual({ width: 540, height: 960 });
    expect(videoAspectRatioSize('16:9')).toEqual({ width: 960, height: 540 });
    expect(videoAspectRatioSize('1:1')).toEqual({ width: 640, height: 640 });
    expect(videoAspectRatioSize('unknown')).toEqual({ width: 960, height: 540 });
    expect(videoAspectRatioLabel('1:1')).toContain('1:1');
    expect(TEXT_TO_VIDEO_TOOL_KEY).toBe('text-to-video');
  });
});

describe('图生视频工具输入契约', () => {
  const base = {
    assetId: crypto.randomUUID(),
    prompt: '让海报里的产品轻轻转动，突出立体质感',
    style: 'product',
    aspectRatio: '16:9',
    durationSeconds: 6,
    motion: 0.6,
  };

  it('校验参考图 UUID、画面描述、可选字幕、运动幅度、风格、比例与时长', () => {
    const ok = imageToVideoInputSchema.safeParse({ ...base, prompt: '  让产品动起来  ', caption: '  限时优惠进行中  ' });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.prompt).toBe('让产品动起来');
      expect(ok.data.caption).toBe('限时优惠进行中');
    }
    expect(imageToVideoInputSchema.safeParse(base).success).toBe(true);
    expect(imageToVideoInputSchema.safeParse({ ...base, assetId: 'not-a-uuid' }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, prompt: '   ' }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, prompt: '字'.repeat(VIDEO_PROMPT_MAX_LENGTH + 1) }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, caption: '字'.repeat(VIDEO_CAPTION_MAX_LENGTH + 1) }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, motion: 0 }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, motion: 1.1 }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, motion: '0.6' }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, motion: VIDEO_MOTION_MIN }).success).toBe(true);
    expect(imageToVideoInputSchema.safeParse({ ...base, motion: VIDEO_MOTION_MAX }).success).toBe(true);
    expect(imageToVideoInputSchema.safeParse({ ...base, style: 'unknown' }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, aspectRatio: '4:3' }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, durationSeconds: 5 }).success).toBe(false);
    expect(imageToVideoInputSchema.safeParse({ ...base, extra: true }).success).toBe(false);
  });

  it('图生视频按秒计价（15 点/秒）', () => {
    expect(IMAGE_TO_VIDEO_TOOL_KEY).toBe('image-to-video');
    expect(IMAGE_TO_VIDEO_COST_PER_SECOND).toBe(15);
    expect(imageToVideoCost(4)).toBe(60);
    expect(imageToVideoCost(6)).toBe(90);
    expect(imageToVideoCost(8)).toBe(120);
    expect(VIDEO_MOTION_DEFAULT).toBe(0.6);
  });
});

describe('高清修复工具输入契约', () => {
  const base = { assetId: crypto.randomUUID(), factor: 2, sharpen: 0.5 };

  it('校验图片 UUID、放大倍数（仅 2/4）与锐化强度（0–1）', () => {
    expect(upscaleInputSchema.safeParse(base).success).toBe(true);
    expect(upscaleInputSchema.safeParse({ ...base, factor: 4, sharpen: 1 }).success).toBe(true);
    expect(upscaleInputSchema.safeParse({ ...base, sharpen: 0 }).success).toBe(true);
    expect(upscaleInputSchema.safeParse({ ...base, assetId: 'not-a-uuid' }).success).toBe(false);
    expect(upscaleInputSchema.safeParse({ ...base, factor: 3 }).success).toBe(false);
    expect(upscaleInputSchema.safeParse({ ...base, factor: 8 }).success).toBe(false);
    expect(upscaleInputSchema.safeParse({ ...base, factor: '2' }).success).toBe(false);
    expect(upscaleInputSchema.safeParse({ ...base, sharpen: -0.1 }).success).toBe(false);
    expect(upscaleInputSchema.safeParse({ ...base, sharpen: 1.1 }).success).toBe(false);
    expect(upscaleInputSchema.safeParse({ ...base, sharpen: '0.5' }).success).toBe(false);
    expect(upscaleInputSchema.safeParse({ ...base, extra: true }).success).toBe(false);
  });

  it('按倍数计价（2× = 10 点，4× = 20 点）并计算输出尺寸（长边上限 4096 等比截断）', () => {
    expect(UPSCALE_TOOL_KEY).toBe('upscale');
    expect(upscaleCost(2)).toBe(UPSCALE_COST_2X);
    expect(upscaleCost(4)).toBe(UPSCALE_COST_4X);
    expect(upscaleCost(2)).toBe(10);
    expect(upscaleCost(4)).toBe(20);
    expect(UPSCALE_FACTORS).toEqual([2, 4]);
    expect(UPSCALE_SHARPEN_DEFAULT).toBe(0.5);
    expect(upscaleTargetSize(640, 480, 2)).toEqual({ width: 1280, height: 960, scale: 2, capped: false });
    expect(upscaleTargetSize(640, 480, 4)).toEqual({ width: 2560, height: 1920, scale: 4, capped: false });
    // 长边 1024 × 4 = 4096 正好不截断
    expect(upscaleTargetSize(1024, 768, 4)).toEqual({ width: 4096, height: 3072, scale: 4, capped: false });
    // 长边 1200 × 4 = 4800 > 4096 → 等比截断到长边 4096
    const capped = upscaleTargetSize(1200, 800, 4);
    expect(capped.width).toBe(4096);
    expect(capped.height).toBe(Math.round(800 * (4096 / 1200)));
    expect(capped.capped).toBe(true);
    expect(capped.scale).toBeLessThan(4);
    // 异常输入兜底
    expect(upscaleTargetSize(0, 0, 2)).toEqual({ width: 2, height: 2, scale: 2, capped: false });
  });
});

describe('视频反推提示词工具输入契约', () => {
  const base = { assetId: crypto.randomUUID(), purpose: 'text-to-video', focus: 'shot' };

  it('校验视频 UUID、复用目标与三选一分析重点，拒绝未知字段', () => {
    expect(videoToPromptInputSchema.safeParse(base).success).toBe(true);
    expect(videoToPromptInputSchema.safeParse({ ...base, purpose: 'image-to-video', focus: 'rhythm' }).success).toBe(true);
    expect(videoToPromptInputSchema.safeParse({ ...base, purpose: 'remix', focus: 'script' }).success).toBe(true);
    expect(videoToPromptInputSchema.safeParse({ ...base, assetId: 'not-a-uuid' }).success).toBe(false);
    expect(videoToPromptInputSchema.safeParse({ ...base, purpose: 'unknown' }).success).toBe(false);
    expect(videoToPromptInputSchema.safeParse({ ...base, focus: 'unknown' }).success).toBe(false);
    expect(videoToPromptInputSchema.safeParse({ ...base, focus: undefined }).success).toBe(false);
    expect(videoToPromptInputSchema.safeParse({ ...base, extra: true }).success).toBe(false);
  });

  it('固定占位计价 15 点/次，并提供选项标签辅助函数', () => {
    expect(VIDEO_TO_PROMPT_TOOL_KEY).toBe('video-to-prompt');
    expect(VIDEO_TO_PROMPT_COST).toBe(15);
    expect(PROMPT_PURPOSES.map((item) => item.value)).toEqual(['text-to-video', 'image-to-video', 'remix']);
    expect(PROMPT_FOCUSES.map((item) => item.value)).toEqual(['shot', 'rhythm', 'script']);
    expect(promptPurposeLabel('remix')).toBe('混剪');
    expect(promptPurposeLabel('unknown')).toBe('文生视频');
    expect(promptFocusLabel('rhythm')).toBe('节奏与剪辑');
    expect(promptFocusLabel('unknown')).toBe('镜头与画面');
  });
});

describe('混剪工具输入契约', () => {
  const base = {
    assetIds: [crypto.randomUUID(), crypto.randomUUID()],
    aspectRatio: '16:9',
    durationSeconds: 6,
    transition: 'cut',
  };

  it('校验素材数量（2–6 个）、不重复、UUID、比例/时长/转场与可选字幕，拒绝未知字段', () => {
    expect(remixInputSchema.safeParse(base).success).toBe(true);
    expect(remixInputSchema.safeParse({ ...base, aspectRatio: '9:16', durationSeconds: 4, transition: 'fade' }).success).toBe(true);
    expect(remixInputSchema.safeParse({ ...base, assetIds: [...base.assetIds, crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()], durationSeconds: 8 }).success).toBe(true);
    expect(remixInputSchema.safeParse({ ...base, caption: '  限时优惠  ' }).success).toBe(true);
    expect(remixInputSchema.parse({ ...base, caption: '  限时优惠  ' }).caption).toBe('限时优惠');
    // 至少 2 个、最多 6 个素材
    expect(remixInputSchema.safeParse({ ...base, assetIds: [crypto.randomUUID()] }).success).toBe(false);
    expect(remixInputSchema.safeParse({ ...base, assetIds: Array.from({ length: REMIX_MAX_ASSETS + 1 }, () => crypto.randomUUID()) }).success).toBe(false);
    expect(remixInputSchema.safeParse({ ...base, assetIds: [] }).success).toBe(false);
    // 素材不能重复
    const dup = crypto.randomUUID();
    expect(remixInputSchema.safeParse({ ...base, assetIds: [dup, dup] }).success).toBe(false);
    // 非法标识与选项
    expect(remixInputSchema.safeParse({ ...base, assetIds: ['not-a-uuid', crypto.randomUUID()] }).success).toBe(false);
    expect(remixInputSchema.safeParse({ ...base, aspectRatio: '4:3' }).success).toBe(false);
    expect(remixInputSchema.safeParse({ ...base, durationSeconds: 5 }).success).toBe(false);
    expect(remixInputSchema.safeParse({ ...base, transition: 'wipe' }).success).toBe(false);
    expect(remixInputSchema.safeParse({ ...base, caption: '字'.repeat(41) }).success).toBe(false);
    expect(remixInputSchema.safeParse({ ...base, extra: true }).success).toBe(false);
  });

  it('按总时长占位计价 12 点/秒，并提供转场标签与片段帧分配辅助函数', () => {
    expect(REMIX_TOOL_KEY).toBe('remix');
    expect(REMIX_MIN_ASSETS).toBe(2);
    expect(REMIX_MAX_ASSETS).toBe(6);
    expect(REMIX_DURATION_OPTIONS).toEqual([4, 6, 8]);
    expect(REMIX_TRANSITIONS.map((item) => item.value)).toEqual(['cut', 'fade']);
    expect(REMIX_COST_PER_SECOND).toBe(12);
    expect(remixCost(4)).toBe(48);
    expect(remixCost(6)).toBe(72);
    expect(remixCost(8)).toBe(96);
    expect(remixTransitionLabel('cut')).toBe('硬切');
    expect(remixTransitionLabel('fade')).toBe('淡入淡出（叠化）');
    expect(remixTransitionLabel('unknown')).toBe('硬切');
    // 总帧数均分给片段，余数帧分给靠前的片段，总和不变
    expect(splitRemixFrames(72, 5)).toEqual([15, 15, 14, 14, 14]);
    expect(splitRemixFrames(48, 6)).toEqual([8, 8, 8, 8, 8, 8]);
    expect(splitRemixFrames(72, 4)).toEqual([18, 18, 18, 18]);
    expect(splitRemixFrames(10, 1)).toEqual([10]);
  });
});

describe('作品契约', () => {
  it('作品列表查询：默认分页；favorite 仅接受 true/false 并转换为布尔值', () => {
    expect(workListQuerySchema.parse({})).toEqual({ limit: 24, favorite: undefined });
    expect(workListQuerySchema.parse({ favorite: 'true' }).favorite).toBe(true);
    expect(workListQuerySchema.parse({ favorite: 'false' }).favorite).toBe(false);
    expect(workListQuerySchema.safeParse({ favorite: 'yes' }).success).toBe(false);
    expect(workListQuerySchema.safeParse({ kind: 'DOCUMENT' }).success).toBe(false);
    expect(workListQuerySchema.safeParse({ cursor: 'not-a-uuid' }).success).toBe(false);
    expect(workListQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(workListQuerySchema.safeParse({ q: 'x'.repeat(81) }).success).toBe(false);
  });

  it('作品更新至少修改标题或收藏之一，标题有长度限制', () => {
    expect(workUpdateSchema.safeParse({}).success).toBe(false);
    expect(workUpdateSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(workUpdateSchema.safeParse({ title: 'x'.repeat(61) }).success).toBe(false);
    expect(workUpdateSchema.parse({ title: '  春季海报  ' }).title).toBe('春季海报');
    expect(workUpdateSchema.parse({ isFavorite: true })).toEqual({ isFavorite: true });
    expect(workUpdateSchema.parse({ title: '新名称', isFavorite: false })).toEqual({ title: '新名称', isFavorite: false });
  });
});
