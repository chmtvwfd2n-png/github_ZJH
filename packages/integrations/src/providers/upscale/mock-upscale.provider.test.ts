import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ClaimedJob } from '@mfaa/core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LocalStorageProvider } from '../../storage/local-storage.provider';
import { MockUpscaleProvider, UPSCALE_EXIF_DESCRIPTION, UPSCALE_WATERMARK_TEXT } from './mock-upscale.provider';

let tempDir: string;
let storage: LocalStorageProvider;
let provider: MockUpscaleProvider;

function makeJob(id = 'job-mock-upscale'): ClaimedJob {
  return {
    id,
    workspaceId: 'ws-1',
    userId: 'user-1',
    toolKey: 'upscale',
    providerKey: 'mock.upscale',
    providerMode: 'MOCK',
    modelKey: null,
    inputJson: '{}',
    costCredits: 10,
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

async function seedImage(key: string, width = 120, height = 90): Promise<Buffer> {
  const overlay = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect x="${Math.round(width * 0.15)}" y="${Math.round(height * 0.2)}" width="${Math.round(width * 0.3)}" height="${Math.round(height * 0.3)}" fill="#FDE68A"/><circle cx="${Math.round(width * 0.75)}" cy="${Math.round(height * 0.65)}" r="${Math.round(Math.min(width, height) * 0.2)}" fill="#22D3EE"/></svg>`,
  );
  const bytes = await sharp({ create: { width, height, channels: 3, background: { r: 90, g: 110, b: 220 } } })
    .composite([{ input: overlay, left: 0, top: 0 }])
    .png()
    .toBuffer();
  await storage.putBuffer(key, bytes);
  return bytes;
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-mock-upscale-'));
  storage = new LocalStorageProvider({ rootDir: tempDir, signingSecret: 'test-signing-secret-1234567890' });
  provider = new MockUpscaleProvider(storage);
});

afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('MockUpscaleProvider 高清修复', () => {
  it('2× 放大：输出 PNG 尺寸翻倍、带演示水印与 EXIF/XMP 元数据与 WebP 缩略图，进度单调递增', async () => {
    const key = 'workspaces/ws-1/assets/test/src-1/original.png';
    await seedImage(key, 120, 90);
    const job = makeJob('job-upscale-1');
    const { context, progress } = makeContext(job);
    const artifacts = await provider.generate(
      { toolKey: 'upscale', factor: 2, sharpen: 0.5, reference: { storageKey: key, mimeType: 'image/png' } },
      context,
    );

    expect(artifacts).toHaveLength(1);
    expect(progress[progress.length - 1]).toBe(98);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
    const artifact = artifacts[0]!;
    expect(artifact).toMatchObject({
      resultType: 'IMAGE',
      mimeType: 'image/png',
      width: 240,
      height: 180,
      durationMs: null,
      isDemo: true,
    });
    expect(artifact.storageKey).toBe('workspaces/ws-1/results/job-upscale-1/1/result.png');
    expect(artifact.thumbnailKey).toBe('workspaces/ws-1/results/job-upscale-1/1/thumbnail.webp');
    expect(artifact.meta).toMatchObject({
      mock: true,
      watermark: true,
      provider: 'mock.upscale',
      factor: 2,
      sharpen: 0.5,
      kernel: 'lanczos3',
      sourceWidth: 120,
      sourceHeight: 90,
      outputWidth: 240,
      outputHeight: 180,
      scale: 2,
      capped: false,
    });

    const png = await storage.getBuffer(artifact.storageKey);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(240);
    expect(meta.height).toBe(180);
    expect(meta.exif).toBeTruthy();
    expect(meta.exif?.toString('utf8')).toContain('Mock');
    expect(meta.exif?.toString('utf8')).toContain('Lanczos3');
    expect(meta.xmp).toBeTruthy();
    expect(meta.xmp?.toString('utf8')).toContain('Mock');

    const thumb = await storage.getBuffer(artifact.thumbnailKey as string);
    const thumbMeta = await sharp(thumb).metadata();
    expect(thumbMeta.format).toBe('webp');
    expect(Math.max(thumbMeta.width ?? 0, thumbMeta.height ?? 0)).toBeLessThanOrEqual(480);
  });

  it('4× 放大且不锐化（sharpen = 0）；结果与原图不同且与源图尺寸成比例', async () => {
    const key = 'workspaces/ws-1/assets/test/src-2/original.png';
    const original = await seedImage(key, 100, 80);
    const { context } = makeContext(makeJob('job-upscale-2'));
    const [artifact] = await provider.generate(
      { toolKey: 'upscale', factor: 4, sharpen: 0, reference: { storageKey: key, mimeType: 'image/png' } },
      context,
    );
    expect(artifact).toMatchObject({ width: 400, height: 320, resultType: 'IMAGE', mimeType: 'image/png' });
    expect(artifact!.meta).toMatchObject({ factor: 4, sharpen: 0, outputWidth: 400, outputHeight: 320, capped: false });
    const output = await storage.getBuffer(artifact!.storageKey);
    expect(output.equals(original)).toBe(false);
  });

  it('水印与元数据文案如实标注 Mock 演示与本地放大非 AI 超分', () => {
    expect(UPSCALE_WATERMARK_TEXT).toContain('演示生成');
    expect(UPSCALE_WATERMARK_TEXT).toContain('MOCK');
    expect(UPSCALE_WATERMARK_TEXT).toContain('非 AI 超分');
    expect(UPSCALE_EXIF_DESCRIPTION).toContain('Mock');
    expect(UPSCALE_EXIF_DESCRIPTION).toContain('非 AI 超分');
  });

  it('参考图文件不存在时以 REFERENCE_IMAGE_NOT_FOUND 永久失败且不写结果', async () => {
    const { context } = makeContext(makeJob('job-upscale-missing'));
    await expect(
      provider.generate(
        { toolKey: 'upscale', factor: 2, sharpen: 0.5, reference: { storageKey: 'refs/not-exist.png', mimeType: 'image/png' } },
        context,
      ),
    ).rejects.toMatchObject({ code: 'REFERENCE_IMAGE_NOT_FOUND' });
    await expect(storage.getBuffer('workspaces/ws-1/results/job-upscale-missing/1/result.png')).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-upscale-missing/1/thumbnail.webp')).rejects.toThrow();
  });

  it('收到中止信号时不写文件并清理已写入内容', async () => {
    const key = 'workspaces/ws-1/assets/test/src-abort/original.png';
    await seedImage(key, 100, 80);
    const controller = new AbortController();
    controller.abort();
    await expect(
      provider.generate(
        { toolKey: 'upscale', factor: 2, sharpen: 0.5, reference: { storageKey: key, mimeType: 'image/png' } },
        makeContext(makeJob('job-upscale-abort'), controller.signal).context,
      ),
    ).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-upscale-abort/1/result.png')).rejects.toThrow();
    await expect(storage.getBuffer('workspaces/ws-1/results/job-upscale-abort/1/thumbnail.webp')).rejects.toThrow();
  });
});
