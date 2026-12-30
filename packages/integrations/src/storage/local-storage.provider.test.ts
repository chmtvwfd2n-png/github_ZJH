import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createStorageProvider } from './factory';
import { LocalStorageProvider } from './local-storage.provider';

let rootDir: string;
let provider: LocalStorageProvider;

beforeEach(async () => {
  rootDir = await mkdtemp(path.join(tmpdir(), 'mfaa-storage-test-'));
  provider = new LocalStorageProvider({ rootDir, signingSecret: 'unit-test-signing-secret' });
});

afterEach(async () => {
  await rm(rootDir, { recursive: true, force: true });
});

describe('LocalStorageProvider', () => {
  it('写入、签名、解析文件并可删除', async () => {
    const key = 'workspaces/ws1/assets/2026/12/a/original.png';
    await provider.putBuffer(key, Buffer.from('hello-image'));

    const url = await provider.createSignedUrl({
      key,
      mimeType: 'image/png',
      ttlSeconds: 60,
      disposition: 'inline',
    });
    expect(url.startsWith('/api/v1/files/')).toBe(true);

    const token = url.split('/').pop() ?? '';
    const resolved = await provider.resolveSignedToken(token);
    expect(resolved).toMatchObject({
      absolutePath: path.resolve(rootDir, key),
      mimeType: 'image/png',
      disposition: 'inline',
      filename: 'download',
    });

    await provider.delete(key);
    await expect(provider.resolveSignedToken(token)).resolves.not.toBeNull();
    // 文件已删除由调用方 stat 判断；这里验证不抛错即可
    await expect(provider.delete(key)).resolves.toBeUndefined();
  });

  it('putFile 复制已有文件并保留下载文件名', async () => {
    const source = path.join(rootDir, 'source.bin');
    await writeFile(source, Buffer.from('file-copy'));
    await provider.putFile('workspaces/ws1/file.mp3', source);

    const url = await provider.createSignedUrl({
      key: 'workspaces/ws1/file.mp3',
      mimeType: 'audio/mpeg',
      ttlSeconds: 60,
      disposition: 'attachment',
      filename: '口播配乐.mp3',
    });
    const resolved = await provider.resolveSignedToken(url.split('/').pop() ?? '');
    expect(resolved).toMatchObject({ disposition: 'attachment', filename: '口播配乐.mp3', mimeType: 'audio/mpeg' });
  });

  it('拒绝被篡改、格式错误或已过期的 token', async () => {
    await provider.putBuffer('workspaces/ws1/a.png', Buffer.from('x'));
    const url = await provider.createSignedUrl({ key: 'workspaces/ws1/a.png', mimeType: 'image/png', ttlSeconds: 60, disposition: 'inline' });
    const token = url.split('/').pop() ?? '';
    const tampered = `${token.slice(0, -2)}${token.endsWith('aa') ? 'bb' : 'aa'}`;

    await expect(provider.resolveSignedToken(tampered)).resolves.toBeNull();
    await expect(provider.resolveSignedToken('not-a-token')).resolves.toBeNull();
    await expect(provider.resolveSignedToken('')).resolves.toBeNull();

    // TTL 为负数时签名立即过期（createSignedUrl 内部至少 +1 秒，这里直接构造过期 payload）
    const expired = await provider.createSignedUrl({ key: 'workspaces/ws1/a.png', mimeType: 'image/png', ttlSeconds: -100, disposition: 'inline' });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await expect(provider.resolveSignedToken(expired.split('/').pop() ?? '')).resolves.toBeNull();
  });

  it('拒绝路径穿越的存储键', async () => {
    await expect(provider.putBuffer('../escape.txt', Buffer.from('x'))).rejects.toThrow('非法的存储键');
    await expect(provider.delete('/absolute/path')).rejects.toThrow('非法的存储键');
    await expect(provider.delete('workspaces/../../escape.txt')).rejects.toThrow('非法的存储键');
  });
});

describe('createStorageProvider', () => {
  it('默认本地适配器可用；S3/OSS 骨架安全降级并说明缺失配置', async () => {
    expect(createStorageProvider({ driver: 'local', localDir: rootDir, signingSecret: 'secret' }).isConfigured()).toBe(true);

    const s3 = createStorageProvider({ driver: 's3', localDir: rootDir, signingSecret: 'secret', env: {} });
    expect(s3.name).toBe('S3');
    expect(s3.isConfigured()).toBe(false);
    expect(s3.missingConfig()).toEqual(['S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']);
    await expect(s3.createSignedUrl({ key: 'a', mimeType: 'image/png', ttlSeconds: 60, disposition: 'inline' })).rejects.toMatchObject({
      code: 'STORAGE_NOT_CONFIGURED',
      status: 503,
    });

    const oss = createStorageProvider({ driver: 'oss', localDir: rootDir, signingSecret: 'secret', env: {} });
    expect(oss.name).toBe('阿里云 OSS');
    expect(oss.missingConfig()).toEqual(['OSS_BUCKET', 'OSS_REGION', 'OSS_ACCESS_KEY_ID', 'OSS_ACCESS_KEY_SECRET']);
    // 即便填满配置，阶段二仍明确为未实现，不伪造成功
    const ossFilled = createStorageProvider({
      driver: 'oss',
      localDir: rootDir,
      signingSecret: 'secret',
      env: { OSS_BUCKET: 'b', OSS_REGION: 'r', OSS_ACCESS_KEY_ID: 'id', OSS_ACCESS_KEY_SECRET: 's' },
    });
    expect(ossFilled.isConfigured()).toBe(false);
    await expect(ossFilled.putBuffer('k', Buffer.from('x'), 'image/png')).rejects.toMatchObject({ code: 'STORAGE_NOT_CONFIGURED' });
  });
});
