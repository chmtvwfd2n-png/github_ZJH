import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ClaimedJob } from '@mfaa/core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LocalStorageProvider } from '../../storage/local-storage.provider';
import { MockVideoPromptProvider, VIDEO_PROMPT_EXIF_DESCRIPTION, VIDEO_PROMPT_WATERMARK_TEXT } from './mock-video-prompt.provider';

let tempDir: string;
let storage: LocalStorageProvider;
let provider: MockVideoPromptProvider;

function makeJob(id = 'job-mock-prompt'): ClaimedJob {
  return {
    id,
    workspaceId: 'ws-1',
    userId: 'user-1',
    toolKey: 'video-to-prompt',
    providerKey: 'mock.video-prompt',
    providerMode: 'MOCK',
    modelKey: null,
    inputJson: '{}',
    costCredits: 15,
    attempts: 1,
    maxAttempts: 3,
    timeoutAt: null,
    isDemo: true,
    createdAt: new Date(),
  };
}

function makeContext(job: ClaimedJob, signal = new AbortController().signal) {
  const progress: number[] = [];
  return {
    progress,
    context: {
      job,
      signal,
      reportProgress: async (value: number) => {
        progress.push(value);
      },
    },
  };
}

const REFERENCE = { storageKey: 'workspaces/ws-1/assets/test/v.mp4', mimeType: 'video/mp4', originalName: '门店探店.mp4', sizeBytes: 2_516_582, durationMs: null };

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-mock-prompt-'));
  storage = new LocalStorageProvider({ rootDir: tempDir, signingSecret: 'test-signing-secret-1234567890' });
  provider = new MockVideoPromptProvider(storage);
});

afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('MockVideoPromptProvider 视频反推提示词', () => {
  it('生成确定性结构化提示词模板（textContent）与结果卡片 PNG（带水印元数据与 WebP 缩略图），进度单调递增', async () => {
    const job = makeJob('job-prompt-1');
    const { context, progress } = makeContext(job);
    const artifacts = await provider.generate(
      { toolKey: 'video-to-prompt', reference: REFERENCE, purpose: 'text-to-video', focus: 'shot' },
      context,
    );

    expect(artifacts).toHaveLength(1);
    expect(progress[progress.length - 1]).toBe(98);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
    const artifact = artifacts[0]!;
    expect(artifact).toMatchObject({
      resultType: 'TEXT',
      mimeType: 'image/png',
      width: 1080,
      height: 1440,
      durationMs: null,
      isDemo: true,
    });
    expect(artifact.storageKey).toBe('workspaces/ws-1/results/job-prompt-1/1/result.png');
    expect(artifact.thumbnailKey).toBe('workspaces/ws-1/results/job-prompt-1/1/thumbnail.webp');

    const text = artifact.textContent ?? '';
    expect(text).toContain('【模拟反推｜非真实视频理解，不解析视频画面内容】');
    expect(text).toContain('来源视频：门店探店.mp4（video/mp4，2.4 MB，时长未解析，按约');
    expect(text).toContain('复用目标：文生视频 · 分析重点：镜头与画面');
    expect(text).toContain('提示词（可直接复制，请按实际视频修改）：');
    expect(text).toContain('结构拆解：');
    expect(text).toContain('1. 开场（约 0–');
    expect(text).toContain('2. 主体（约 ');
    expect(text).toContain('3. 结尾（约 ');
    expect(text).toContain('补充建议：镜头与画面');
    expect(text).toContain('未分析视频画面、音频或字幕，不代表真实视频理解结果');

    expect(artifact.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.video-prompt',
      purpose: 'text-to-video',
      focus: 'shot',
      estimatedDuration: true,
      sourceMimeType: 'video/mp4',
      sourceSizeBytes: 2_516_582,
    });
    expect(artifact.meta?.shotCount).toBeGreaterThanOrEqual(3);
    expect(artifact.meta?.shotCount).toBeLessThanOrEqual(5);
    expect(artifact.meta?.textLength).toBe(Array.from(text).length);

    const png = await storage.getBuffer(artifact.storageKey);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(1080);
    expect(meta.height).toBe(1440);
    expect(meta.exif?.toString('utf8')).toContain('Mock');
    expect(meta.xmp?.toString('utf8')).toContain('Mock');
    expect(meta.xmp?.toString('utf8')).toContain('非真实视频理解');

    const thumb = await storage.getBuffer(artifact.thumbnailKey as string);
    const thumbMeta = await sharp(thumb).metadata();
    expect(thumbMeta.format).toBe('webp');
    expect(Math.max(thumbMeta.width ?? 0, thumbMeta.height ?? 0)).toBeLessThanOrEqual(480);

    // 同一视频 + 同一选项（不同任务）→ 文本与卡片完全一致（确定性）
    const again = await provider.generate(
      { toolKey: 'video-to-prompt', reference: REFERENCE, purpose: 'text-to-video', focus: 'shot' },
      makeContext(makeJob('job-prompt-2')).context,
    );
    expect(again[0]!.textContent).toBe(text);
    expect(await storage.getBuffer(again[0]!.thumbnailKey as string)).toEqual(thumb);
  });

  it('不同复用目标/分析重点生成不同模板；已知时长时使用真实时长且不标记 estimatedDuration', async () => {
    const withDuration = { ...REFERENCE, originalName: '新春活动成片.webm', mimeType: 'video/webm', sizeBytes: 1_048_576, durationMs: 12_000 };
    const [a] = await provider.generate(
      { toolKey: 'video-to-prompt', reference: withDuration, purpose: 'remix', focus: 'rhythm' },
      makeContext(makeJob('job-prompt-3')).context,
    );
    const [b] = await provider.generate(
      { toolKey: 'video-to-prompt', reference: withDuration, purpose: 'image-to-video', focus: 'script' },
      makeContext(makeJob('job-prompt-4')).context,
    );
    const textA = a!.textContent ?? '';
    const textB = b!.textContent ?? '';
    expect(textA).toContain('时长约 12 秒');
    expect(textA).toContain('复用目标：混剪 · 分析重点：节奏与剪辑');
    expect(textA).toContain('补充建议：节奏与剪辑');
    expect(a!.meta).toMatchObject({ purpose: 'remix', focus: 'rhythm', estimatedDuration: false });
    expect(textB).toContain('复用目标：图生视频 · 分析重点：口播文案');
    expect(textB).toContain('口播按“提问 → 卖点 → 行动号召”展开');
    expect(textB).toContain('补充建议：口播文案');
    expect(b!.meta).toMatchObject({ purpose: 'image-to-video', focus: 'script', estimatedDuration: false });
    expect(textA).not.toBe(textB);
  });

  it('水印与元数据文案如实标注 Mock 演示、非真实视频理解与不解析视频内容', () => {
    expect(VIDEO_PROMPT_WATERMARK_TEXT).toContain('演示结果');
    expect(VIDEO_PROMPT_WATERMARK_TEXT).toContain('MOCK');
    expect(VIDEO_PROMPT_WATERMARK_TEXT).toContain('非真实视频理解');
    expect(VIDEO_PROMPT_EXIF_DESCRIPTION).toContain('Mock');
    expect(VIDEO_PROMPT_EXIF_DESCRIPTION).toContain('不解析视频画面');
    expect(VIDEO_PROMPT_EXIF_DESCRIPTION).toContain('非真实视频理解');
  });

  it('收到中止信号时不写文件并清理已写入内容', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      provider.generate(
        { toolKey: 'video-to-prompt', reference: REFERENCE, purpose: 'text-to-video', focus: 'shot' },
        makeContext(makeJob('job-prompt-abort'), controller.signal).context,
      ),
    ).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-prompt-abort/1/result.png')).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-prompt-abort/1/thumbnail.webp')).rejects.toThrow();
  });
});
