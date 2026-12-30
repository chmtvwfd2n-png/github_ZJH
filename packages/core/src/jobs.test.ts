import { ERROR_CODES } from '@mfaa/contracts';
import { describe, expect, it } from 'vitest';

import { isAppError } from './errors';
import { createGenerationToolRegistry } from './tool.catalog';
import { MOCK_ECHO_COST_CREDITS, MOCK_ECHO_TOOL_KEY, mockEchoInputSchema } from './tools/mock-echo';

describe('生成工具注册表与内部测试工具 mock.echo', () => {
  it('仅非生产且模拟引擎模式下注册内部测试工具', () => {
    const enabled = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'mock' });
    expect(enabled.get(MOCK_ECHO_TOOL_KEY)?.internal).toBe(true);
    expect(enabled.requireAvailable(MOCK_ECHO_TOOL_KEY).estimateCost({ text: 'hello' })).toBe(MOCK_ECHO_COST_CREDITS);
    expect(enabled.requireAvailable(MOCK_ECHO_TOOL_KEY).isDemo).toBe(true);

    const disabled = createGenerationToolRegistry({ internalToolsEnabled: false, engineMode: 'mock' });
    const real = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'real' });
    expect(disabled.get(MOCK_ECHO_TOOL_KEY)).toBeUndefined();
    expect(real.get(MOCK_ECHO_TOOL_KEY)).toBeUndefined();

    for (const registry of [disabled, real]) {
      try {
        registry.requireAvailable(MOCK_ECHO_TOOL_KEY);
        throw new Error('应当抛出 TOOL_NOT_AVAILABLE');
      } catch (error) {
        expect(isAppError(error)).toBe(true);
        if (isAppError(error)) {
          expect(error.code).toBe(ERROR_CODES.TOOL_NOT_AVAILABLE);
          expect(error.status).toBe(400);
        }
      }
    }
  });

  it('输入校验拒绝未知字段、空白文本与越界参数', () => {
    expect(mockEchoInputSchema.safeParse({ text: '   ' }).success).toBe(false);
    expect(mockEchoInputSchema.safeParse({ text: 'ok', unexpected: true }).success).toBe(false);
    expect(mockEchoInputSchema.safeParse({ text: 'ok', delayMs: 30_001 }).success).toBe(false);
    expect(mockEchoInputSchema.safeParse({ text: 'ok', steps: 0 }).success).toBe(false);
    expect(mockEchoInputSchema.safeParse({ text: 'ok', failure: 'weird' }).success).toBe(false);
    expect(mockEchoInputSchema.safeParse({ text: 'ok', failure: 'retryable', failUntilAttempt: 2 }).success).toBe(true);
  });

  it('输入摘要只包含长度与选项，不泄露原文（用于审计与调用日志）', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'mock' });
    const tool = registry.requireAvailable(MOCK_ECHO_TOOL_KEY);
    const secret = '这是一段不应出现在日志里的完整提示词-secret-prompt';
    const parsed = tool.inputSchema.parse({ text: secret, delayMs: 10, failure: 'retryable', failUntilAttempt: 2 });
    const summary = tool.summarizeInput(parsed);
    expect(summary).toEqual({ textLength: Array.from(secret).length, steps: 3, delayMs: 10, failure: 'retryable' });
    expect(JSON.stringify(summary)).not.toContain('secret-prompt');
    expect(JSON.stringify(summary)).not.toContain('不应出现在日志里');
  });

  it('内部测试工具 mock.echo 不出现在工具目录；阶段七开放文生图、图生图、数字人口播、文生视频、图生视频、高清修复、视频反推提示词与混剪', async () => {
    const { TOOL_CATALOG } = await import('@mfaa/contracts');
    const keys: string[] = TOOL_CATALOG.map((tool) => tool.key);
    const available: string[] = TOOL_CATALOG.filter((tool) => tool.availability === 'available').map((tool) => tool.key);
    expect(keys).not.toContain(MOCK_ECHO_TOOL_KEY);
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
  });
});

describe('图片工具注册表（文生图 / 图生图）', () => {
  it('模拟模式注册文生图与图生图：服务端计价、演示标识为 true', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: false, engineMode: 'mock' });
    const t2i = registry.requireAvailable('text-to-image');
    expect(t2i).toMatchObject({ providerKey: 'mock.image', providerMode: 'MOCK', isDemo: true, internal: false });
    expect(t2i.estimateCost({ prompt: '春季新品', aspectRatio: '1:1', style: 'poster', count: 3 })).toBe(30);
    expect(t2i.summarizeInput({ prompt: '春季新品海报', aspectRatio: '3:4', style: 'poster', count: 2 })).toEqual({
      promptLength: 6,
      hasNegativePrompt: false,
      aspectRatio: '3:4',
      style: 'poster',
      count: 2,
    });

    const i2i = registry.requireAvailable('image-to-image');
    expect(i2i).toMatchObject({ providerKey: 'mock.image', providerMode: 'MOCK', isDemo: true });
    expect(i2i.estimateCost({ assetId: 'x', prompt: '国潮', strength: 0.6, style: 'guochao' })).toBe(15);
    expect(JSON.stringify(i2i.summarizeInput({ assetId: 'x', prompt: '机密提示词', strength: 0.6, style: 'guochao' }))).not.toContain(
      '机密提示词',
    );
    // mock.echo 关闭内部工具时仍然不注册
    expect(registry.get(MOCK_ECHO_TOOL_KEY)).toBeUndefined();
  });

  it('真实模式（PROVIDER_MODE=real）：图片工具因供应商未配置返回 PROVIDER_NOT_CONFIGURED(503)，不编造接口', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'real' });
    expect(registry.get(MOCK_ECHO_TOOL_KEY)).toBeUndefined();
    for (const key of ['text-to-image', 'image-to-image']) {
      try {
        registry.requireAvailable(key);
        throw new Error('应当抛出 PROVIDER_NOT_CONFIGURED');
      } catch (error) {
        expect(isAppError(error)).toBe(true);
        if (isAppError(error)) {
          expect(error.code).toBe(ERROR_CODES.PROVIDER_NOT_CONFIGURED);
          expect(error.status).toBe(503);
        }
      }
    }
    const tool = registry.get('text-to-image');
    expect(tool?.providerMode).toBe('REAL');
    expect(tool?.isDemo).toBe(false);
  });
});

describe('数字人工具注册表（avatar）', () => {
  it('模拟模式注册数字人：按文案长度计价、演示标识为 true、摘要不含文案原文、含授权确认声明', async () => {
    const { AVATAR_CONSENT_STATEMENT, AVATAR_CONSENT_TYPE, AVATAR_CONSENT_VERSION } = await import('@mfaa/contracts');
    const { avatarConsentHash } = await import('./tools/avatar-tool');
    const registry = createGenerationToolRegistry({ internalToolsEnabled: false, engineMode: 'mock' });
    const avatar = registry.requireAvailable('avatar');
    expect(avatar).toMatchObject({ providerKey: 'mock.avatar', providerMode: 'MOCK', isDemo: true, internal: false });

    const input = {
      roleId: 'xiaoya' as const,
      voiceId: 'warm-female' as const,
      script: '机密口播文案-春季新品-不应出现在日志-9f3a',
      speed: 1,
      aspectRatio: '9:16' as const,
      consentConfirmed: true as const,
    };
    expect(avatar.estimateCost(input)).toBe(15);
    expect(avatar.estimateCost({ ...input, script: '字'.repeat(101) })).toBe(30);

    const summary = avatar.summarizeInput(input);
    expect(summary).toEqual({
      roleId: 'xiaoya',
      voiceId: 'warm-female',
      scriptLength: Array.from(input.script).length,
      speed: 1,
      aspectRatio: '9:16',
      consentConfirmed: true,
    });
    expect(JSON.stringify(summary)).not.toContain('机密口播文案');
    expect(JSON.stringify(summary)).not.toContain('9f3a');

    const consent = avatar.consent?.(input);
    expect(consent).toEqual({
      type: AVATAR_CONSENT_TYPE,
      documentVersion: AVATAR_CONSENT_VERSION,
      documentHash: avatarConsentHash(),
      statement: AVATAR_CONSENT_STATEMENT,
    });
    expect(consent?.documentHash).toMatch(/^[0-9a-f]{64}$/);

    // 未勾选授权确认时输入校验直接拒绝
    const { consentConfirmed: _omitted, ...withoutConsent } = input;
    expect(avatar.inputSchema.safeParse(withoutConsent).success).toBe(false);
    expect(avatar.inputSchema.safeParse({ ...input, consentConfirmed: false }).success).toBe(false);
  });

  it('真实模式（PROVIDER_MODE=real）：数字人因供应商未配置返回 PROVIDER_NOT_CONFIGURED(503)，不编造接口', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'real' });
    try {
      registry.requireAvailable('avatar');
      throw new Error('应当抛出 PROVIDER_NOT_CONFIGURED');
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe(ERROR_CODES.PROVIDER_NOT_CONFIGURED);
        expect(error.status).toBe(503);
      }
    }
    const tool = registry.get('avatar');
    expect(tool?.providerMode).toBe('REAL');
    expect(tool?.isDemo).toBe(false);
    expect(tool?.consent?.({} as never)).toBeNull();
  });
});

describe('文生视频工具注册表（text-to-video）', () => {
  it('模拟模式注册文生视频：按秒计价、演示标识为 true、摘要不含画面描述原文、无需授权确认', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: false, engineMode: 'mock' });
    const tool = registry.requireAvailable('text-to-video');
    expect(tool).toMatchObject({ providerKey: 'mock.video', providerMode: 'MOCK', isDemo: true, internal: false });
    expect(tool.consent).toBeUndefined();

    const input = {
      prompt: '机密画面描述-春季新品-不应出现在日志-3a7b',
      caption: '限时优惠进行中',
      style: 'product' as const,
      aspectRatio: '9:16' as const,
      durationSeconds: 6 as const,
    };
    expect(tool.estimateCost(input)).toBe(60);
    expect(tool.estimateCost({ ...input, durationSeconds: 4 })).toBe(40);
    expect(tool.estimateCost({ ...input, durationSeconds: 8 })).toBe(80);

    const summary = tool.summarizeInput(input);
    expect(summary).toEqual({
      promptLength: Array.from(input.prompt).length,
      hasCaption: true,
      captionLength: Array.from(input.caption).length,
      style: 'product',
      aspectRatio: '9:16',
      durationSeconds: 6,
    });
    expect(JSON.stringify(summary)).not.toContain('机密画面描述');
    expect(JSON.stringify(summary)).not.toContain('3a7b');
    expect(JSON.stringify(summary)).not.toContain('限时优惠进行中');

    const withoutCaption = tool.summarizeInput({ prompt: '春季新品', style: 'tech', aspectRatio: '16:9', durationSeconds: 4 });
    expect(withoutCaption).toEqual({ promptLength: 4, hasCaption: false, style: 'tech', aspectRatio: '16:9', durationSeconds: 4 });
  });

  it('真实模式（PROVIDER_MODE=real）：文生视频因供应商未配置返回 PROVIDER_NOT_CONFIGURED(503)，不编造接口', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'real' });
    try {
      registry.requireAvailable('text-to-video');
      throw new Error('应当抛出 PROVIDER_NOT_CONFIGURED');
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe(ERROR_CODES.PROVIDER_NOT_CONFIGURED);
        expect(error.status).toBe(503);
      }
    }
    const tool = registry.get('text-to-video');
    expect(tool?.providerMode).toBe('REAL');
    expect(tool?.isDemo).toBe(false);
  });
});

describe('图生视频工具注册表（image-to-video）', () => {
  it('模拟模式注册图生视频：按秒计价、演示标识为 true、摘要不含画面描述与字幕原文、记录参考图与运动幅度', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: false, engineMode: 'mock' });
    const tool = registry.requireAvailable('image-to-video');
    expect(tool).toMatchObject({ providerKey: 'mock.video', providerMode: 'MOCK', isDemo: true, internal: false });
    expect(tool.consent).toBeUndefined();
    expect(typeof tool.validateInput).toBe('function');

    const input = {
      assetId: '00000000-0000-4000-8000-000000000001',
      prompt: '机密画面描述-让海报产品转动-不应出现在日志-4d2a',
      caption: '限时优惠进行中',
      motion: 0.75,
      style: 'product' as const,
      aspectRatio: '16:9' as const,
      durationSeconds: 6 as const,
    };
    expect(tool.estimateCost(input)).toBe(90);
    expect(tool.estimateCost({ ...input, durationSeconds: 4 })).toBe(60);
    expect(tool.estimateCost({ ...input, durationSeconds: 8 })).toBe(120);

    const summary = tool.summarizeInput(input);
    expect(summary).toEqual({
      promptLength: Array.from(input.prompt).length,
      hasCaption: true,
      captionLength: Array.from(input.caption).length,
      assetId: input.assetId,
      motion: 0.75,
      style: 'product',
      aspectRatio: '16:9',
      durationSeconds: 6,
    });
    expect(JSON.stringify(summary)).not.toContain('机密画面描述');
    expect(JSON.stringify(summary)).not.toContain('4d2a');
    expect(JSON.stringify(summary)).not.toContain('限时优惠进行中');

    const withoutCaption = tool.summarizeInput({ ...input, caption: undefined });
    expect(withoutCaption.hasCaption).toBe(false);
    expect('captionLength' in withoutCaption).toBe(false);
  });

  it('真实模式（PROVIDER_MODE=real）：图生视频因供应商未配置返回 PROVIDER_NOT_CONFIGURED(503)，不编造接口', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'real' });
    try {
      registry.requireAvailable('image-to-video');
      throw new Error('应当抛出 PROVIDER_NOT_CONFIGURED');
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe(ERROR_CODES.PROVIDER_NOT_CONFIGURED);
        expect(error.status).toBe(503);
      }
    }
    const tool = registry.get('image-to-video');
    expect(tool?.providerMode).toBe('REAL');
    expect(tool?.isDemo).toBe(false);
  });
});

describe('混剪工具注册表（remix）', () => {
  it('模拟模式注册混剪：按总时长 12 点/秒计价（4/6/8 秒 = 48/72/96 点）、演示标识为 true、摘要不含素材原文、注册了 validateInput、无需授权确认', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: false, engineMode: 'mock' });
    const tool = registry.requireAvailable('remix');
    expect(tool).toMatchObject({ providerKey: 'mock.remix', providerMode: 'MOCK', isDemo: true, internal: false });
    expect(tool.consent).toBeUndefined();
    expect(typeof tool.validateInput).toBe('function');

    const input = {
      assetIds: ['00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012'],
      aspectRatio: '9:16' as const,
      durationSeconds: 4 as const,
      transition: 'fade' as const,
      caption: '限时优惠',
    };
    expect(tool.estimateCost(input)).toBe(48);
    expect(tool.estimateCost({ ...input, durationSeconds: 6 })).toBe(72);
    expect(tool.estimateCost({ ...input, durationSeconds: 8 })).toBe(96);
    expect(tool.summarizeInput(input)).toEqual({
      assetCount: 3,
      aspectRatio: '9:16',
      durationSeconds: 4,
      transition: 'fade',
      hasCaption: true,
      captionLength: 4,
    });
    expect(JSON.stringify(tool.summarizeInput(input))).not.toContain('限时优惠');
    const withoutCaption = tool.summarizeInput({ ...input, transition: 'cut', caption: undefined });
    expect(withoutCaption).toEqual({ assetCount: 3, aspectRatio: '9:16', durationSeconds: 4, transition: 'cut', hasCaption: false });
    expect('captionLength' in withoutCaption).toBe(false);
  });

  it('真实模式（PROVIDER_MODE=real）：混剪因供应商未配置返回 PROVIDER_NOT_CONFIGURED(503)，不编造接口', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'real' });
    try {
      registry.requireAvailable('remix');
      throw new Error('应当抛出 PROVIDER_NOT_CONFIGURED');
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe(ERROR_CODES.PROVIDER_NOT_CONFIGURED);
        expect(error.status).toBe(503);
      }
    }
    const tool = registry.get('remix');
    expect(tool?.providerMode).toBe('REAL');
    expect(tool?.isDemo).toBe(false);
  });
});

describe('高清修复工具注册表（upscale）', () => {
  it('模拟模式注册高清修复：按倍数计价（2×=10、4×=20）、演示标识为 true、摘要不含原文、注册了 validateInput、无需授权确认', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: false, engineMode: 'mock' });
    const tool = registry.requireAvailable('upscale');
    expect(tool).toMatchObject({ providerKey: 'mock.upscale', providerMode: 'MOCK', isDemo: true, internal: false });
    expect(tool.consent).toBeUndefined();
    expect(typeof tool.validateInput).toBe('function');

    const input = { assetId: '00000000-0000-4000-8000-000000000002', factor: 2 as const, sharpen: 0.5 };
    expect(tool.estimateCost(input)).toBe(10);
    expect(tool.estimateCost({ ...input, factor: 4 })).toBe(20);
    expect(tool.summarizeInput(input)).toEqual({ assetId: input.assetId, factor: 2, sharpen: 0.5 });
  });

  it('真实模式（PROVIDER_MODE=real）：高清修复因供应商未配置返回 PROVIDER_NOT_CONFIGURED(503)，不编造接口', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'real' });
    try {
      registry.requireAvailable('upscale');
      throw new Error('应当抛出 PROVIDER_NOT_CONFIGURED');
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe(ERROR_CODES.PROVIDER_NOT_CONFIGURED);
        expect(error.status).toBe(503);
      }
    }
    const tool = registry.get('upscale');
    expect(tool?.providerMode).toBe('REAL');
    expect(tool?.isDemo).toBe(false);
  });
});

describe('视频反推提示词工具注册表（video-to-prompt）', () => {
  it('模拟模式注册视频反推提示词：固定 15 点、演示标识为 true、摘要仅含视频 ID 与选项、注册了 validateInput、无需授权确认', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: false, engineMode: 'mock' });
    const tool = registry.requireAvailable('video-to-prompt');
    expect(tool).toMatchObject({ providerKey: 'mock.video-prompt', providerMode: 'MOCK', isDemo: true, internal: false });
    expect(tool.consent).toBeUndefined();
    expect(typeof tool.validateInput).toBe('function');

    const input = { assetId: '00000000-0000-4000-8000-000000000003', purpose: 'remix' as const, focus: 'rhythm' as const };
    expect(tool.estimateCost(input)).toBe(15);
    expect(tool.summarizeInput(input)).toEqual({ assetId: input.assetId, purpose: 'remix', focus: 'rhythm' });
  });

  it('真实模式（PROVIDER_MODE=real）：视频反推提示词因供应商未配置返回 PROVIDER_NOT_CONFIGURED(503)，不编造接口', () => {
    const registry = createGenerationToolRegistry({ internalToolsEnabled: true, engineMode: 'real' });
    try {
      registry.requireAvailable('video-to-prompt');
      throw new Error('应当抛出 PROVIDER_NOT_CONFIGURED');
    } catch (error) {
      expect(isAppError(error)).toBe(true);
      if (isAppError(error)) {
        expect(error.code).toBe(ERROR_CODES.PROVIDER_NOT_CONFIGURED);
        expect(error.status).toBe(503);
      }
    }
    const tool = registry.get('video-to-prompt');
    expect(tool?.providerMode).toBe('REAL');
    expect(tool?.isDemo).toBe(false);
  });
});
