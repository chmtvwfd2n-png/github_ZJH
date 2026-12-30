import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ClaimedJob } from '@mfaa/core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LocalStorageProvider } from '../../storage/local-storage.provider';
import {
  AVATAR_VIDEO_COMMENT,
  AVATAR_WATERMARK_TEXT,
  MockAvatarProvider,
  buildSubtitleSegments,
  resolveFfmpegPath,
} from './mock-avatar.provider';

let tempDir: string;
let storage: LocalStorageProvider;
let provider: MockAvatarProvider;
const ffmpegPath = resolveFfmpegPath();

function makeJob(id = 'job-mock-avatar', toolKey = 'avatar'): ClaimedJob {
  return {
    id,
    workspaceId: 'ws-1',
    userId: 'user-1',
    toolKey,
    providerKey: 'mock.avatar',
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

const SECRET_SCRIPT = '这是一段不应出现在结果元数据里的口播文案-春季新品限时优惠-8f2c';

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-mock-avatar-'));
  storage = new LocalStorageProvider({ rootDir: tempDir, signingSecret: 'test-signing-secret-1234567890' });
  provider = new MockAvatarProvider(storage);
});

afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('MockAvatarProvider 数字人口播', () => {
  it('合成带演示水印与元数据的 MP4 演示视频与 WebP 封面，进度单调递增，不泄露文案原文', async () => {
    expect(ffmpegPath).toBeTruthy();
    const job = makeJob('job-avatar-1');
    const { context, progress } = makeContext(job);
    const artifacts = await provider.generate(
      { toolKey: 'avatar', roleId: 'xiaoya', voiceId: 'warm-female', script: SECRET_SCRIPT, speed: 1, aspectRatio: '9:16' },
      context,
    );

    expect(artifacts).toHaveLength(1);
    expect(progress[progress.length - 1]).toBe(98);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);

    const artifact = artifacts[0]!;
    expect(artifact).toMatchObject({
      resultType: 'VIDEO',
      mimeType: 'video/mp4',
      width: 540,
      height: 960,
      durationMs: 7000,
      isDemo: true,
    });
    expect(artifact.storageKey).toBe('workspaces/ws-1/results/job-avatar-1/1/result.mp4');
    expect(artifact.thumbnailKey).toBe('workspaces/ws-1/results/job-avatar-1/1/poster.webp');
    expect(artifact.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.avatar',
      roleId: 'xiaoya',
      voiceId: 'warm-female',
      speed: 1,
      aspectRatio: '9:16',
      durationSeconds: 7,
      fps: 12,
      hasAudio: false,
      realVoice: false,
    });
    expect(JSON.stringify(artifact)).not.toContain('春季新品限时优惠');
    expect(JSON.stringify(artifact)).not.toContain('8f2c');

    const mp4 = await storage.getBuffer(artifact.storageKey);
    // MP4 容器与 H.264 视频轨
    expect(mp4.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(mp4.includes(Buffer.from('moov'))).toBe(true);
    expect(mp4.includes(Buffer.from('avc1'))).toBe(true);
    expect(mp4.includes(Buffer.from('mp4a'))).toBe(false);
    // 元数据如实标注 Mock 演示（不伪造真实数字人）
    expect(mp4.includes(Buffer.from('Mock'))).toBe(true);
    expect(mp4.includes(Buffer.from('非真实数字人'))).toBe(true);
    expect(mp4.length).toBeGreaterThan(5_000);

    // 用 ffmpeg 实际解码校验：无错误、约 7 秒、540x960、无音轨
    const probeDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-avatar-probe-'));
    try {
      const probeFile = path.join(probeDir, 'result.mp4');
      await writeFile(probeFile, mp4);
      const decode = spawnSync(ffmpegPath!, ['-hide_banner', '-v', 'error', '-i', probeFile, '-f', 'null', '-'], { encoding: 'utf8' });
      expect(decode.status).toBe(0);
      expect(decode.stderr.trim()).toBe('');
      const info = spawnSync(ffmpegPath!, ['-hide_banner', '-i', probeFile], { encoding: 'utf8' });
      const combined = `${info.stderr}`;
      expect(combined).toContain('Video: h264');
      expect(combined).toContain('540x960');
      expect(combined).toMatch(/Duration: 00:00:07\.0/);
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

  it('支持 16:9 横屏、短文案最短 4 秒，角色配色与时长写入结果', async () => {
    const job = makeJob('job-avatar-2');
    const { context } = makeContext(job);
    const artifacts = await provider.generate(
      { toolKey: 'avatar', roleId: 'aming', voiceId: 'steady-male', script: '新品上市', speed: 1.2, aspectRatio: '16:9' },
      context,
    );
    const artifact = artifacts[0]!;
    expect(artifact).toMatchObject({ width: 960, height: 540, durationMs: 4000, resultType: 'VIDEO', mimeType: 'video/mp4' });
    expect(artifact.meta).toMatchObject({ roleId: 'aming', voiceId: 'steady-male', aspectRatio: '16:9', durationSeconds: 4, scriptLength: 4 });
  });

  it('水印与元数据文案如实标注 Mock 演示与非真实数字人', () => {
    expect(AVATAR_WATERMARK_TEXT).toContain('演示结果');
    expect(AVATAR_WATERMARK_TEXT).toContain('MOCK');
    expect(AVATAR_WATERMARK_TEXT).toContain('非真实数字人');
    expect(AVATAR_VIDEO_COMMENT).toContain('Mock');
    expect(AVATAR_VIDEO_COMMENT).toContain('不含真实语音与口型');
  });

  it('字幕分段：每行最多 18 字符宽、每段最多 2 行', () => {
    const segments = buildSubtitleSegments('春季新品上市，限时优惠进行中！欢迎来到直播间，今天给大家带来三款明星单品，点击下方链接立即抢购。');
    expect(segments.length).toBeGreaterThanOrEqual(2);
    for (const segment of segments) {
      expect(segment.length).toBeGreaterThanOrEqual(1);
      expect(segment.length).toBeLessThanOrEqual(2);
      for (const line of segment) {
        expect(Array.from(line).length).toBeLessThanOrEqual(19);
      }
    }
    expect(buildSubtitleSegments('你好').length).toBe(1);
  });

  it('收到中止信号时不写文件并清理已写入内容', async () => {
    const job = makeJob('job-avatar-abort');
    const controller = new AbortController();
    controller.abort();
    await expect(
      provider.generate(
        { toolKey: 'avatar', roleId: 'lele', voiceId: 'bright-female', script: '会被中止的口播文案', speed: 1, aspectRatio: '9:16' },
        makeContext(job, controller.signal).context,
      ),
    ).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-avatar-abort/1/result.mp4')).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-avatar-abort/1/poster.webp')).rejects.toThrow();
  });
});
