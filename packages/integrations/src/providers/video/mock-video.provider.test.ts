import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ClaimedJob } from '@mfaa/core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LocalStorageProvider } from '../../storage/local-storage.provider';
import { resolveFfmpegPath } from './mock-video.kit';
import { MockVideoProvider, VIDEO_DEMO_COMMENT, VIDEO_WATERMARK_TEXT, buildVideoShots } from './mock-video.provider';

let tempDir: string;
let storage: LocalStorageProvider;
let provider: MockVideoProvider;
const ffmpegPath = resolveFfmpegPath();

function makeJob(id = 'job-mock-video', toolKey = 'text-to-video'): ClaimedJob {
  return {
    id,
    workspaceId: 'ws-1',
    userId: 'user-1',
    toolKey,
    providerKey: 'mock.video',
    providerMode: 'MOCK',
    modelKey: null,
    inputJson: '{}',
    costCredits: 60,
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

const SECRET_PROMPT = '这是一段不应出现在结果元数据里的画面描述-春季新品主播展示细节-6b1e';

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-mock-video-'));
  storage = new LocalStorageProvider({ rootDir: tempDir, signingSecret: 'test-signing-secret-1234567890' });
  provider = new MockVideoProvider(storage);
});

afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('MockVideoProvider 文生视频', () => {
  it('合成带演示水印与元数据的 MP4 演示视频与 WebP 封面，进度单调递增，不泄露画面描述原文', async () => {
    expect(ffmpegPath).toBeTruthy();
    const job = makeJob('job-video-1');
    const { context, progress } = makeContext(job);
    const artifacts = await provider.generate(
      { toolKey: 'text-to-video', prompt: SECRET_PROMPT, caption: '限时优惠进行中', style: 'product', aspectRatio: '16:9', durationSeconds: 6 },
      context,
    );

    expect(artifacts).toHaveLength(1);
    expect(progress[progress.length - 1]).toBe(98);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);

    const artifact = artifacts[0]!;
    expect(artifact).toMatchObject({
      resultType: 'VIDEO',
      mimeType: 'video/mp4',
      width: 960,
      height: 540,
      durationMs: 6000,
      isDemo: true,
    });
    expect(artifact.storageKey).toBe('workspaces/ws-1/results/job-video-1/1/result.mp4');
    expect(artifact.thumbnailKey).toBe('workspaces/ws-1/results/job-video-1/1/poster.webp');
    expect(artifact.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.video',
      style: 'product',
      aspectRatio: '16:9',
      durationSeconds: 6,
      fps: 12,
      hasCaption: true,
      hasAudio: false,
    });
    expect(artifact.meta?.shots).toBeGreaterThanOrEqual(1);
    expect(artifact.meta?.shots).toBeLessThanOrEqual(3);
    expect(JSON.stringify(artifact)).not.toContain('春季新品主播展示细节');
    expect(JSON.stringify(artifact)).not.toContain('6b1e');
    expect(JSON.stringify(artifact)).not.toContain('限时优惠进行中');

    const mp4 = await storage.getBuffer(artifact.storageKey);
    expect(mp4.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(mp4.includes(Buffer.from('moov'))).toBe(true);
    expect(mp4.includes(Buffer.from('avc1'))).toBe(true);
    expect(mp4.includes(Buffer.from('mp4a'))).toBe(false);
    expect(mp4.includes(Buffer.from('Mock'))).toBe(true);
    expect(mp4.includes(Buffer.from('非真实 AI 生成'))).toBe(true);
    expect(mp4.length).toBeGreaterThan(5_000);

    // 用 ffmpeg 实际解码校验：无错误、6 秒、960x540、h264、无音轨
    const probeDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-video-probe-'));
    try {
      const probeFile = path.join(probeDir, 'result.mp4');
      await writeFile(probeFile, mp4);
      const decode = spawnSync(ffmpegPath!, ['-hide_banner', '-v', 'error', '-i', probeFile, '-f', 'null', '-'], { encoding: 'utf8' });
      expect(decode.status).toBe(0);
      expect(decode.stderr.trim()).toBe('');
      const info = spawnSync(ffmpegPath!, ['-hide_banner', '-i', probeFile], { encoding: 'utf8' });
      const combined = `${info.stderr}`;
      expect(combined).toContain('Video: h264');
      expect(combined).toContain('960x540');
      expect(combined).toMatch(/Duration: 00:00:06\.0/);
      expect(combined).not.toContain('Audio:');
    } finally {
      await rm(probeDir, { recursive: true, force: true });
    }

    const poster = await storage.getBuffer(artifact.thumbnailKey as string);
    const posterMeta = await sharp(poster).metadata();
    expect(posterMeta.format).toBe('webp');
    expect(Math.max(posterMeta.width ?? 0, posterMeta.height ?? 0)).toBeLessThanOrEqual(480);
    expect(posterMeta.width).toBeGreaterThan(0);
  });

  it('支持 9:16 竖屏、1:1 方屏与 4 秒最短时长，可选字幕缺省时不写入字幕长度', async () => {
    const { context } = makeContext(makeJob('job-video-2'));
    const [portrait] = await provider.generate(
      { toolKey: 'text-to-video', prompt: '门店探店短视频镜头', style: 'store', aspectRatio: '9:16', durationSeconds: 4 },
      context,
    );
    expect(portrait).toMatchObject({ width: 540, height: 960, durationMs: 4000, resultType: 'VIDEO', mimeType: 'video/mp4' });
    expect(portrait!.meta).toMatchObject({ style: 'store', aspectRatio: '9:16', durationSeconds: 4, hasCaption: false });
    expect(portrait!.meta && 'captionLength' in portrait!.meta).toBe(false);

    const { context: squareContext } = makeContext(makeJob('job-video-3'));
    const [square] = await provider.generate(
      { toolKey: 'text-to-video', prompt: '节日促销信息流短片', style: 'festival', aspectRatio: '1:1', durationSeconds: 8 },
      squareContext,
    );
    expect(square).toMatchObject({ width: 640, height: 640, durationMs: 8000, resultType: 'VIDEO' });
    expect(square!.meta).toMatchObject({ style: 'festival', aspectRatio: '1:1', durationSeconds: 8, fps: 12 });
  });

  it('水印与元数据文案如实标注 Mock 演示与非真实 AI 生成', () => {
    expect(VIDEO_WATERMARK_TEXT).toContain('演示结果');
    expect(VIDEO_WATERMARK_TEXT).toContain('MOCK');
    expect(VIDEO_WATERMARK_TEXT).toContain('非真实 AI 生成');
    expect(VIDEO_DEMO_COMMENT).toContain('Mock');
    expect(VIDEO_DEMO_COMMENT).toContain('非真实 AI 生成');
  });

  it('分镜拆分：最多 3 个镜头、每镜头最多 3–4 行', () => {
    const longPrompt = '字'.repeat(300);
    const shots = buildVideoShots(longPrompt, { promptUnitsPerLine: 13, maxPromptLines: 4 });
    expect(shots.length).toBeGreaterThan(1);
    expect(shots.length).toBeLessThanOrEqual(3);
    for (const shot of shots) {
      expect(shot.length).toBeGreaterThanOrEqual(1);
      expect(shot.length).toBeLessThanOrEqual(4);
    }
    expect(buildVideoShots('春季新品上市', { promptUnitsPerLine: 13, maxPromptLines: 4 })).toEqual([['春季新品上市']]);
    // 超出 12 行时以省略号截断
    const veryLong = buildVideoShots('字'.repeat(300), { promptUnitsPerLine: 8, maxPromptLines: 4 });
    expect(veryLong.length).toBe(3);
    expect(veryLong[2]![veryLong[2]!.length - 1]!.endsWith('…') || veryLong[1]![veryLong[1]!.length - 1]!.endsWith('…')).toBe(true);
  });

  it('图生视频：基于参考图合成带镜头缩放/平移运动与文字排版示意的 MP4，记录参考图来源与运动幅度', async () => {
    expect(ffmpegPath).toBeTruthy();
    const reference = await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 236, g: 72, b: 153 } } })
      .composite([
        { input: Buffer.from('<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg"><rect x="80" y="80" width="300" height="220" fill="#FDE68A"/><circle cx="600" cy="380" r="150" fill="#22D3EE"/></svg>'), left: 0, top: 0 },
      ])
      .png()
      .toBuffer();
    const referenceKey = 'refs/ws-1/reference-1.png';
    await storage.putBuffer(referenceKey, reference);

    const job = makeJob('job-i2v-1', 'image-to-video');
    const { context, progress } = makeContext(job);
    const artifacts = await provider.generate(
      {
        toolKey: 'image-to-video',
        prompt: SECRET_PROMPT,
        caption: '限时优惠进行中',
        motion: 0.8,
        style: 'fresh',
        aspectRatio: '16:9',
        durationSeconds: 4,
        reference: { storageKey: referenceKey, mimeType: 'image/png' },
      },
      context,
    );

    expect(artifacts).toHaveLength(1);
    expect(progress[progress.length - 1]).toBe(98);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
    const artifact = artifacts[0]!;
    expect(artifact).toMatchObject({
      resultType: 'VIDEO',
      mimeType: 'video/mp4',
      width: 960,
      height: 540,
      durationMs: 4000,
      isDemo: true,
    });
    expect(artifact.storageKey).toBe('workspaces/ws-1/results/job-i2v-1/1/result.mp4');
    expect(artifact.thumbnailKey).toBe('workspaces/ws-1/results/job-i2v-1/1/poster.webp');
    expect(artifact.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.video',
      source: 'REFERENCE_IMAGE',
      motion: 0.8,
      style: 'fresh',
      aspectRatio: '16:9',
      durationSeconds: 4,
      fps: 12,
      hasCaption: true,
      captionLength: 7,
      hasAudio: false,
    });
    expect(JSON.stringify(artifact)).not.toContain('春季新品主播展示细节');
    expect(JSON.stringify(artifact)).not.toContain('限时优惠进行中');

    const mp4 = await storage.getBuffer(artifact.storageKey);
    expect(mp4.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(mp4.includes(Buffer.from('moov'))).toBe(true);
    expect(mp4.includes(Buffer.from('avc1'))).toBe(true);
    expect(mp4.includes(Buffer.from('Mock'))).toBe(true);
    expect(mp4.length).toBeGreaterThan(10_000);

    const probeDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-video-probe-'));
    try {
      const probeFile = path.join(probeDir, 'result.mp4');
      await writeFile(probeFile, mp4);
      const decode = spawnSync(ffmpegPath!, ['-hide_banner', '-v', 'error', '-i', probeFile, '-f', 'null', '-'], { encoding: 'utf8' });
      expect(decode.status).toBe(0);
      expect(decode.stderr.trim()).toBe('');
      const info = spawnSync(ffmpegPath!, ['-hide_banner', '-i', probeFile], { encoding: 'utf8' });
      const combined = `${info.stderr}`;
      expect(combined).toContain('Video: h264');
      expect(combined).toContain('960x540');
      expect(combined).toMatch(/Duration: 00:00:04\.0/);
      expect(combined).not.toContain('Audio:');
    } finally {
      await rm(probeDir, { recursive: true, force: true });
    }

    const poster = await storage.getBuffer(artifact.thumbnailKey as string);
    const posterMeta = await sharp(poster).metadata();
    expect(posterMeta.format).toBe('webp');
    expect(Math.max(posterMeta.width ?? 0, posterMeta.height ?? 0)).toBeLessThanOrEqual(480);
  });

  it('图生视频：参考图文件不存在时以 REFERENCE_IMAGE_NOT_FOUND 永久失败且不写结果', async () => {
    const job = makeJob('job-i2v-missing', 'image-to-video');
    const { context } = makeContext(job);
    await expect(
      provider.generate(
        {
          toolKey: 'image-to-video',
          prompt: '让参考图动起来',
          motion: 0.6,
          style: 'product',
          aspectRatio: '9:16',
          durationSeconds: 4,
          reference: { storageKey: 'refs/ws-1/not-exist.png', mimeType: 'image/png' },
        },
        context,
      ),
    ).rejects.toMatchObject({ code: 'REFERENCE_IMAGE_NOT_FOUND' });
    await expect(storage.getBuffer('workspaces/ws-1/results/job-i2v-missing/1/result.mp4')).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-i2v-missing/1/poster.webp')).rejects.toThrow();
  });

  it('收到中止信号时不写文件并清理已写入内容', async () => {
    const job = makeJob('job-video-abort');
    const controller = new AbortController();
    controller.abort();
    await expect(
      provider.generate(
        { toolKey: 'text-to-video', prompt: '会被中止的画面描述', style: 'tech', aspectRatio: '16:9', durationSeconds: 4 },
        makeContext(job, controller.signal).context,
      ),
    ).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-video-abort/1/result.mp4')).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-video-abort/1/poster.webp')).rejects.toThrow();
  });
});
