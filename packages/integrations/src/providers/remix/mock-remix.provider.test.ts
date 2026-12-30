import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ClaimedJob, RemixAssetInput } from '@mfaa/core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LocalStorageProvider } from '../../storage/local-storage.provider';
import { resolveFfmpegPath } from '../video/mock-video.kit';
import {
  MockRemixProvider,
  REMIX_DEMO_COMMENT,
  REMIX_WATERMARK_TEXT,
  computeRemixTimeline,
  truncateLabel,
} from './mock-remix.provider';

let tempDir: string;
let storage: LocalStorageProvider;
let provider: MockRemixProvider;
const ffmpegPath = resolveFfmpegPath();

const IMAGE_A_KEY = 'assets/ws-1/image-a.png';
const IMAGE_B_KEY = 'assets/ws-1/image-b.png';
const SECRET_NAME = '机密素材名称-不应出现在元数据-7f3a';

function makeJob(id = 'job-mock-remix'): ClaimedJob {
  return {
    id,
    workspaceId: 'ws-1',
    userId: 'user-1',
    toolKey: 'remix',
    providerKey: 'mock.remix',
    providerMode: 'MOCK',
    modelKey: null,
    inputJson: '{}',
    costCredits: 72,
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

function imageAsset(id: string, storageKey: string, originalName: string): RemixAssetInput {
  return { assetId: id, kind: 'IMAGE', storageKey, mimeType: 'image/png', originalName };
}

function videoAsset(id: string, storageKey: string, originalName: string): RemixAssetInput {
  return { assetId: id, kind: 'VIDEO', storageKey, mimeType: 'video/mp4', originalName };
}

async function makePng(width: number, height: number, color: { r: number; g: number; b: number }): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: color } })
    .composite([
      {
        input: Buffer.from(
          `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect x="${Math.round(width * 0.1)}" y="${Math.round(height * 0.1)}" width="${Math.round(width * 0.3)}" height="${Math.round(height * 0.3)}" fill="#FDE68A"/><circle cx="${Math.round(width * 0.7)}" cy="${Math.round(height * 0.65)}" r="${Math.round(Math.min(width, height) * 0.2)}" fill="#22D3EE"/></svg>`,
        ),
        left: 0,
        top: 0,
      },
    ])
    .png()
    .toBuffer();
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-mock-remix-'));
  storage = new LocalStorageProvider({ rootDir: tempDir, signingSecret: 'test-signing-secret-1234567890' });
  provider = new MockRemixProvider(storage);
  await storage.putBuffer(IMAGE_A_KEY, await makePng(640, 480, { r: 236, g: 72, b: 153 }));
  await storage.putBuffer(IMAGE_B_KEY, await makePng(480, 640, { r: 59, g: 130, b: 246 }));
});

afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('MockRemixProvider 混剪', () => {
  it('图片 + 视频素材按顺序合成为带演示水印与元数据的 MP4 与 WebP 封面（叠化转场），视频素材只显示占位卡不读取文件', async () => {
    expect(ffmpegPath).toBeTruthy();
    const job = makeJob('job-remix-1');
    const { context, progress } = makeContext(job);
    const artifacts = await provider.generate(
      {
        toolKey: 'remix',
        assets: [
          imageAsset('asset-img-1', IMAGE_A_KEY, SECRET_NAME),
          // 视频素材的存储键故意指向不存在的文件：Mock 不应读取视频文件
          videoAsset('asset-vid-1', 'assets/ws-1/not-exist.mp4', SECRET_NAME),
        ],
        aspectRatio: '16:9',
        durationSeconds: 6,
        transition: 'fade',
        caption: '限时优惠进行中',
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
      durationMs: 6000,
      isDemo: true,
    });
    expect(artifact.storageKey).toBe('workspaces/ws-1/results/job-remix-1/1/result.mp4');
    expect(artifact.thumbnailKey).toBe('workspaces/ws-1/results/job-remix-1/1/poster.webp');
    expect(artifact.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.remix',
      assetCount: 2,
      imageCount: 1,
      videoCount: 1,
      aspectRatio: '16:9',
      durationSeconds: 6,
      transition: 'fade',
      transitionLabel: '淡入淡出（叠化）',
      fps: 12,
      clipFrames: [36, 36],
      hasCaption: true,
      captionLength: 7,
      hasAudio: false,
    });
    expect(Number(artifact.meta?.fadeFrames)).toBeGreaterThan(0);
    expect(JSON.stringify(artifact)).not.toContain(SECRET_NAME);
    expect(JSON.stringify(artifact)).not.toContain('限时优惠进行中');

    const mp4 = await storage.getBuffer(artifact.storageKey);
    expect(mp4.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(mp4.includes(Buffer.from('moov'))).toBe(true);
    expect(mp4.includes(Buffer.from('avc1'))).toBe(true);
    expect(mp4.includes(Buffer.from('mp4a'))).toBe(false);
    expect(mp4.includes(Buffer.from('Mock'))).toBe(true);
    expect(mp4.includes(Buffer.from('非真实剪辑'))).toBe(true);
    expect(mp4.length).toBeGreaterThan(5_000);

    // 用 ffmpeg 实际解码校验：无错误、6 秒、960x540、h264、无音轨
    const probeDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-remix-probe-'));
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

  it('多图片素材硬切：支持 9:16 竖屏、1:1 方屏、4 秒最短时长与 8 秒最长时长，可选字幕缺省时不写入字幕长度', async () => {
    const { context } = makeContext(makeJob('job-remix-2'));
    const [portrait] = await provider.generate(
      {
        toolKey: 'remix',
        assets: [
          imageAsset('asset-a', IMAGE_A_KEY, '门店门头.png'),
          imageAsset('asset-b', IMAGE_B_KEY, '产品特写.png'),
          videoAsset('asset-c', 'assets/ws-1/missing.mp4', '探店片段.mp4'),
        ],
        aspectRatio: '9:16',
        durationSeconds: 4,
        transition: 'cut',
      },
      context,
    );
    expect(portrait).toMatchObject({ width: 540, height: 960, durationMs: 4000, resultType: 'VIDEO', mimeType: 'video/mp4' });
    expect(portrait!.meta).toMatchObject({
      assetCount: 3,
      imageCount: 2,
      videoCount: 1,
      aspectRatio: '9:16',
      durationSeconds: 4,
      transition: 'cut',
      transitionLabel: '硬切',
      fadeFrames: 0,
      hasCaption: false,
      hasAudio: false,
    });
    // 4 秒 = 48 帧，均分给 3 个片段：16 / 16 / 16
    expect(portrait!.meta?.clipFrames).toEqual([16, 16, 16]);
    expect(portrait!.meta && 'captionLength' in portrait!.meta).toBe(false);

    const { context: squareContext } = makeContext(makeJob('job-remix-3'));
    const [square] = await provider.generate(
      {
        toolKey: 'remix',
        assets: [
          imageAsset('asset-a', IMAGE_A_KEY, '新品主图.png'),
          imageAsset('asset-b', IMAGE_B_KEY, '活动海报.png'),
        ],
        aspectRatio: '1:1',
        durationSeconds: 8,
        transition: 'fade',
      },
      squareContext,
    );
    expect(square).toMatchObject({ width: 640, height: 640, durationMs: 8000, resultType: 'VIDEO' });
    expect(square!.meta).toMatchObject({ aspectRatio: '1:1', durationSeconds: 8, fps: 12, clipFrames: [48, 48] });
  });

  it('水印与元数据文案如实标注 Mock 演示与程序合成，不冒充真实剪辑成片', () => {
    expect(REMIX_WATERMARK_TEXT).toContain('演示结果');
    expect(REMIX_WATERMARK_TEXT).toContain('MOCK');
    expect(REMIX_WATERMARK_TEXT).toContain('非真实混剪成片');
    expect(REMIX_DEMO_COMMENT).toContain('Mock');
    expect(REMIX_DEMO_COMMENT).toContain('非真实剪辑');
    expect(REMIX_DEMO_COMMENT).toContain('不解析');
  });

  it('图片素材文件不存在时以 REFERENCE_ASSET_NOT_FOUND 永久失败且不写结果', async () => {
    const job = makeJob('job-remix-missing');
    const { context } = makeContext(job);
    await expect(
      provider.generate(
        {
          toolKey: 'remix',
          assets: [
            imageAsset('asset-missing', 'assets/ws-1/not-exist.png', '已删除的图片.png'),
            imageAsset('asset-a', IMAGE_A_KEY, '门店门头.png'),
          ],
          aspectRatio: '9:16',
          durationSeconds: 4,
          transition: 'cut',
        },
        context,
      ),
    ).rejects.toMatchObject({ code: 'REFERENCE_ASSET_NOT_FOUND' });
    await expect(storage.getBuffer('workspaces/ws-1/results/job-remix-missing/1/result.mp4')).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-remix-missing/1/poster.webp')).rejects.toThrow();
  });

  it('收到中止信号时不写文件并清理已写入内容', async () => {
    const job = makeJob('job-remix-abort');
    const controller = new AbortController();
    controller.abort();
    await expect(
      provider.generate(
        {
          toolKey: 'remix',
          assets: [
            imageAsset('asset-a', IMAGE_A_KEY, '门店门头.png'),
            imageAsset('asset-b', IMAGE_B_KEY, '产品特写.png'),
          ],
          aspectRatio: '16:9',
          durationSeconds: 4,
          transition: 'cut',
        },
        makeContext(job, controller.signal).context,
      ),
    ).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-remix-abort/1/result.mp4')).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-remix-abort/1/poster.webp')).rejects.toThrow();
  });

  it('片段帧分配与叠化帧数：总帧数守恒、余数帧分给靠前片段，叠化帧数不超过最短片段的 1/3', () => {
    const cut = computeRemixTimeline(48, 3, 'cut');
    expect(cut.frames).toEqual([16, 16, 16]);
    expect(cut.starts).toEqual([0, 16, 32]);
    expect(cut.fadeFrames).toBe(0);

    const fade = computeRemixTimeline(72, 5, 'fade');
    expect(fade.frames).toEqual([15, 15, 14, 14, 14]);
    expect(fade.starts).toEqual([0, 15, 30, 44, 58]);
    expect(fade.frames.reduce((sum, count) => sum + count, 0)).toBe(72);
    expect(fade.fadeFrames).toBe(4);

    // 片段很短时叠化帧数按最短片段缩短
    const short = computeRemixTimeline(48, 6, 'fade');
    expect(short.frames).toEqual([8, 8, 8, 8, 8, 8]);
    expect(short.fadeFrames).toBe(2);
  });

  it('过长素材名称按字符截断并追加省略号', () => {
    expect(truncateLabel('门店门头', 12)).toBe('门店门头');
    expect(truncateLabel('这是一个非常非常非常长的素材名称用于测试截断', 8)).toBe('这是一个非常非…');
    expect(Array.from(truncateLabel('一二三四五六七八九十', 5))).toHaveLength(5);
  });
});
