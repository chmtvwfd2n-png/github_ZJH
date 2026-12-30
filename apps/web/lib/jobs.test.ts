import { describe, expect, it } from 'vitest';

import {
  JOB_STATUS_BADGE_VARIANT,
  buildRecreationHref,
  countActiveJobs,
  describeJobInputSummary,
  isActiveJobStatus,
  toolIconName,
} from './jobs';

describe('任务中心本地辅助函数', () => {
  it('进行中状态判断与计数（queued/running）', () => {
    expect(isActiveJobStatus('queued')).toBe(true);
    expect(isActiveJobStatus('running')).toBe(true);
    expect(isActiveJobStatus('succeeded')).toBe(false);
    expect(isActiveJobStatus('failed')).toBe(false);
    expect(isActiveJobStatus('cancelled')).toBe(false);
    expect(countActiveJobs([{ status: 'queued' }, { status: 'running' }, { status: 'succeeded' }, { status: 'failed' }])).toBe(2);
    expect(JOB_STATUS_BADGE_VARIANT).toMatchObject({ queued: 'secondary', running: 'default', succeeded: 'success', failed: 'destructive', cancelled: 'outline' });
  });

  it('脱敏输入摘要格式化：文生图、图生图与内部模拟工具', () => {
    expect(
      describeJobInputSummary({
        toolKey: 'text-to-image',
        inputSummary: { promptLength: 31, hasNegativePrompt: true, aspectRatio: '3:4', style: 'guochao', count: 2 },
      }),
    ).toBe('3:4 · 国潮 · 2 张 · 提示词 31 字');
    expect(
      describeJobInputSummary({
        toolKey: 'image-to-image',
        inputSummary: { promptLength: 12, style: 'tech', strength: 0.75, assetId: 'x' },
      }),
    ).toBe('科技未来 · 重绘强度 0.75 · 提示词 12 字');
    expect(
      describeJobInputSummary({
        toolKey: 'avatar',
        inputSummary: { roleId: 'xiaoya', voiceId: 'warm-female', scriptLength: 22, speed: 1, aspectRatio: '9:16', consentConfirmed: true },
      }),
    ).toBe('小雅 · 温和女声 · 语速 1× · 文案 22 字');
    expect(
      describeJobInputSummary({ toolKey: 'avatar', inputSummary: { roleId: 'unknown', voiceId: 'unknown', scriptLength: 5, speed: 1.2 } }),
    ).toBe('语速 1.2× · 文案 5 字');
    expect(
      describeJobInputSummary({
        toolKey: 'text-to-video',
        inputSummary: { promptLength: 40, hasCaption: true, captionLength: 7, style: 'product', aspectRatio: '16:9', durationSeconds: 6 },
      }),
    ).toBe('产品展示 · 16:9 · 6 秒 · 提示词 40 字 · 含字幕');
    expect(
      describeJobInputSummary({
        toolKey: 'text-to-video',
        inputSummary: { promptLength: 8, hasCaption: false, style: 'fresh', aspectRatio: '9:16', durationSeconds: 4 },
      }),
    ).toBe('清新生活 · 9:16 · 4 秒 · 提示词 8 字');
    expect(
      describeJobInputSummary({
        toolKey: 'image-to-video',
        inputSummary: { promptLength: 30, hasCaption: true, captionLength: 7, assetId: 'x', motion: 0.8, style: 'fresh', aspectRatio: '16:9', durationSeconds: 4 },
      }),
    ).toBe('清新生活 · 16:9 · 4 秒 · 运动幅度 0.8 · 提示词 30 字 · 含字幕');
    expect(
      describeJobInputSummary({
        toolKey: 'image-to-video',
        inputSummary: { promptLength: 9, hasCaption: false, assetId: 'x', motion: 0.5, style: 'festival', aspectRatio: '1:1', durationSeconds: 6 },
      }),
    ).toBe('节日促销 · 1:1 · 6 秒 · 运动幅度 0.5 · 提示词 9 字');
    expect(describeJobInputSummary({ toolKey: 'upscale', inputSummary: { assetId: 'x', factor: 2, sharpen: 0.5 } })).toBe('放大 2× · 锐化 0.5');
    expect(describeJobInputSummary({ toolKey: 'upscale', inputSummary: { assetId: 'x', factor: 4, sharpen: 0 } })).toBe('放大 4× · 不锐化');
    expect(describeJobInputSummary({ toolKey: 'video-to-prompt', inputSummary: { assetId: 'x', purpose: 'text-to-video', focus: 'shot' } })).toBe('文生视频 · 镜头与画面');
    expect(describeJobInputSummary({ toolKey: 'video-to-prompt', inputSummary: { assetId: 'x', purpose: 'remix', focus: 'script' } })).toBe('混剪 · 口播文案');
    expect(
      describeJobInputSummary({
        toolKey: 'remix',
        inputSummary: { assetCount: 3, aspectRatio: '9:16', durationSeconds: 6, transition: 'fade', hasCaption: true, captionLength: 4 },
      }),
    ).toBe('3 个素材 · 9:16 · 6 秒 · 淡入淡出（叠化） · 含字幕');
    expect(
      describeJobInputSummary({
        toolKey: 'remix',
        inputSummary: { assetCount: 2, aspectRatio: '16:9', durationSeconds: 4, transition: 'cut', hasCaption: false },
      }),
    ).toBe('2 个素材 · 16:9 · 4 秒 · 硬切');
    expect(describeJobInputSummary({ toolKey: 'mock.echo', inputSummary: { textLength: 5 } })).toBe('模拟任务 · 文本 5 字');
    expect(describeJobInputSummary({ toolKey: 'text-to-image', inputSummary: null })).toBe('');
    expect(toolIconName('text-to-image')).toBe('image');
    expect(toolIconName('mock.echo')).toBe('list-checks');
  });

  it('再次创作链接指向来源工具页并携带 fromJob；缺少来源时返回 null', () => {
    expect(buildRecreationHref('text-to-image', 'job-1')).toBe('/app/text-to-image?fromJob=job-1');
    expect(buildRecreationHref('image-to-image', 'job-2')).toBe('/app/image-to-image?fromJob=job-2');
    expect(buildRecreationHref('avatar', 'job-avatar')).toBe('/app/avatar?fromJob=job-avatar');
    expect(buildRecreationHref('text-to-video', 'job-video')).toBe('/app/text-to-video?fromJob=job-video');
    expect(buildRecreationHref('image-to-video', 'job-i2v')).toBe('/app/image-to-video?fromJob=job-i2v');
    expect(buildRecreationHref('upscale', 'job-up')).toBe('/app/upscale?fromJob=job-up');
    expect(buildRecreationHref('video-to-prompt', 'job-vp')).toBe('/app/video-to-prompt?fromJob=job-vp');
    expect(buildRecreationHref('remix', 'job-remix')).toBe('/app/remix?fromJob=job-remix');
    expect(buildRecreationHref('mock.echo', 'job-3')).toBeNull();
    expect(buildRecreationHref('text-to-image', null)).toBeNull();
    expect(buildRecreationHref(null, 'job-1')).toBeNull();
  });
});
