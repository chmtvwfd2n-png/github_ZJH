import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ClaimedJob } from '@mfaa/core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LocalStorageProvider } from '../../storage/local-storage.provider';
import { EXIF_DESCRIPTION, MockImageProvider, WATERMARK_TEXT } from './mock-image.provider';

let tempDir: string;
let storage: LocalStorageProvider;
let provider: MockImageProvider;

function makeJob(id = 'job-mock-image'): ClaimedJob {
  return {
    id,
    workspaceId: 'ws-1',
    userId: 'user-1',
    toolKey: 'text-to-image',
    providerKey: 'mock.image',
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

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'mfaa-mock-image-'));
  storage = new LocalStorageProvider({ rootDir: tempDir, signingSecret: 'test-signing-secret-1234567890' });
  provider = new MockImageProvider(storage);
});

afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('MockImageProvider 文生图', () => {
  it('按数量与比例生成 PNG 结果与 WebP 缩略图，带演示水印元数据，进度单调递增', async () => {
    const job = makeJob('job-t2i');
    const { context, progress } = makeContext(job);
    const artifacts = await provider.generate(
      { toolKey: 'text-to-image', prompt: '春季新品上市，清新紫色调，限时优惠', style: 'poster', aspectRatio: '3:4', count: 2 },
      context,
    );

    expect(artifacts).toHaveLength(2);
    expect(progress[progress.length - 1]).toBe(98);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);

    for (const [index, artifact] of artifacts.entries()) {
      expect(artifact).toMatchObject({
        resultType: 'IMAGE',
        mimeType: 'image/png',
        width: 768,
        height: 1024,
        isDemo: true,
      });
      expect(artifact.storageKey).toBe(`workspaces/ws-1/results/job-t2i/${index + 1}/result.png`);
      const png = await storage.getBuffer(artifact.storageKey);
      const metadata = await sharp(png).metadata();
      expect(metadata.width).toBe(768);
      expect(metadata.height).toBe(1024);
      expect(metadata.format).toBe('png');
      // 文件内嵌水印元数据：EXIF 与 XMP
      expect(metadata.exif).toBeTruthy();
      expect(metadata.exif?.toString('utf8')).toContain('Mock');
      expect(metadata.xmp).toBeTruthy();
      expect(metadata.xmp?.toString('utf8')).toContain('Mock');

      expect(artifact.thumbnailKey).toBe(`workspaces/ws-1/results/job-t2i/${index + 1}/thumbnail.webp`);
      const thumb = await storage.getBuffer(artifact.thumbnailKey as string);
      const thumbMeta = await sharp(thumb).metadata();
      expect(thumbMeta.format).toBe('webp');
      expect(Math.max(thumbMeta.width ?? 0, thumbMeta.height ?? 0)).toBeLessThanOrEqual(480);

      expect(artifact.meta).toMatchObject({ mock: true, watermark: true, provider: 'mock.image', style: 'poster', aspectRatio: '3:4' });
      expect(JSON.stringify(artifact)).not.toContain('春季新品上市');
    }

    // 同一任务与序号生成结果确定（seed 相同 → 字节一致）
    const again = await provider.generate(
      { toolKey: 'text-to-image', prompt: '春季新品上市，清新紫色调，限时优惠', style: 'poster', aspectRatio: '3:4', count: 2 },
      makeContext(job).context,
    );
    expect(await storage.getBuffer(again[0]!.storageKey)).toEqual(await storage.getBuffer(artifacts[0]!.storageKey));
  });

  it('水印文案与 EXIF 描述如实标注 Mock 演示', () => {
    expect(WATERMARK_TEXT).toContain('演示生成');
    expect(WATERMARK_TEXT).toContain('MOCK');
    expect(EXIF_DESCRIPTION).toContain('Mock');
    expect(EXIF_DESCRIPTION).toContain('非真实 AI 生成');
  });

  it('收到中止信号时不写文件并清理已写入内容', async () => {
    const job = makeJob('job-abort');
    const controller = new AbortController();
    controller.abort();
    await expect(
      provider.generate(
        { toolKey: 'text-to-image', prompt: '会被中止', style: 'tech', aspectRatio: '16:9', count: 2 },
        makeContext(job, controller.signal).context,
      ),
    ).rejects.toThrow();
    await expect(storage.getBuffer(`workspaces/ws-1/results/job-abort/1/result.png`)).rejects.toThrow();
  });
});

describe('MockImageProvider 图生图', () => {
  it('读取参考图并输出同尺寸的合成演示图，记录参考图元数据', async () => {
    const baseJob = makeJob('job-ref');
    const [reference] = await provider.generate(
      { toolKey: 'text-to-image', prompt: '门店实拍参考图', style: 'fresh', aspectRatio: '1:1', count: 1 },
      makeContext(baseJob).context,
    );
    const job = { ...makeJob('job-i2i'), toolKey: 'image-to-image' };
    const artifacts = await provider.generate(
      {
        toolKey: 'image-to-image',
        prompt: '换成国潮红金风格',
        style: 'guochao',
        aspectRatio: '1:1',
        count: 1,
        strength: 0.7,
        reference: { storageKey: reference!.storageKey, mimeType: 'image/png' },
      },
      makeContext(job).context,
    );
    expect(artifacts).toHaveLength(1);
    const artifact = artifacts[0]!;
    expect(artifact).toMatchObject({ width: 1024, height: 1024, isDemo: true });
    expect(artifact.meta).toMatchObject({ mock: true, watermark: true, source: 'REFERENCE_IMAGE', strength: 0.7 });
    const output = await storage.getBuffer(artifact.storageKey);
    const referenceBytes = await storage.getBuffer(reference!.storageKey);
    expect(output.equals(referenceBytes)).toBe(false);
    const metadata = await sharp(output).metadata();
    expect(metadata.width).toBe(1024);
    expect(metadata.exif?.toString('utf8')).toContain('Mock');
  });
});
