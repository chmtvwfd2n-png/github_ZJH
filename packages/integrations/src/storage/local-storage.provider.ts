import { createHmac, timingSafeEqual } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { ERROR_CODES } from '@mfaa/contracts';
import { AppError, type LocalSignedFile, type SignedUrlInput, type StorageDisposition, type StorageProvider } from '@mfaa/core';

export interface LocalStorageOptions {
  rootDir: string;
  signingSecret: string;
  /** 本地签名文件路由前缀；默认 /api/v1/files */
  publicBasePath?: string;
}

interface LocalTokenPayload {
  k: string;
  m: string;
  d: StorageDisposition;
  n?: string;
  e: number;
}

function safeEqualText(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

/**
 * 本地磁盘存储适配器（开发/演示）：
 * - 文件保存在非公开的私有目录（默认 data/uploads），不通过静态目录暴露
 * - 访问一律使用 HMAC-SHA256 签名、带过期时间的 token，由 API 的 /api/v1/files/:token 校验并支持 Range
 * - 生产多实例/多机部署请替换为 S3/OSS 适配器（见 cloud-storage.provider.ts）
 */
export class LocalStorageProvider implements StorageProvider {
  readonly name = 'local';
  private readonly rootDir: string;
  private readonly signingSecret: string;
  private readonly publicBasePath: string;

  constructor(options: LocalStorageOptions) {
    this.rootDir = path.resolve(options.rootDir);
    this.signingSecret = options.signingSecret;
    this.publicBasePath = (options.publicBasePath ?? '/api/v1/files').replace(/\/+$/, '');
  }

  missingConfig(): string[] {
    const missing: string[] = [];
    if (!this.rootDir) {
      missing.push('LOCAL_STORAGE_DIR');
    }
    if (!this.signingSecret) {
      missing.push('SIGNED_URL_SECRET');
    }
    return missing;
  }

  isConfigured(): boolean {
    return this.missingConfig().length === 0;
  }

  private resolveKey(key: string): string {
    if (
      !key ||
      key.startsWith('/') ||
      key.includes('\\') ||
      key.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
    ) {
      throw new Error('非法的存储键');
    }
    const target = path.resolve(this.rootDir, key);
    const rootPrefix = this.rootDir.endsWith(path.sep) ? this.rootDir : `${this.rootDir}${path.sep}`;
    if (!target.startsWith(rootPrefix)) {
      throw new Error('非法的存储键');
    }
    return target;
  }

  private async ensureParent(target: string): Promise<void> {
    await mkdir(path.dirname(target), { recursive: true });
  }

  async putFile(key: string, sourcePath: string): Promise<void> {
    const target = this.resolveKey(key);
    await this.ensureParent(target);
    await copyFile(sourcePath, target);
  }

  async putBuffer(key: string, data: Buffer): Promise<void> {
    const target = this.resolveKey(key);
    await this.ensureParent(target);
    await writeFile(target, data);
  }

  async getBuffer(key: string): Promise<Buffer> {
    return readFile(this.resolveKey(key));
  }

  async delete(key: string): Promise<void> {
    const target = this.resolveKey(key);
    await rm(target, { force: true });
  }

  private sign(encodedPayload: string): string {
    return createHmac('sha256', this.signingSecret).update(encodedPayload).digest('base64url');
  }

  async createSignedUrl(input: SignedUrlInput): Promise<string> {
    if (!this.isConfigured()) {
      throw new AppError(ERROR_CODES.STORAGE_NOT_CONFIGURED, 503, '本地存储尚未配置，无法生成签名地址');
    }
    const payload: LocalTokenPayload = {
      k: input.key,
      m: input.mimeType,
      d: input.disposition,
      ...(input.filename ? { n: input.filename } : {}),
      e: Math.floor(Date.now() / 1000) + Math.max(1, Math.floor(input.ttlSeconds)),
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    return `${this.publicBasePath}/${encoded}.${this.sign(encoded)}`;
  }

  async resolveSignedToken(token: string): Promise<LocalSignedFile | null> {
    if (!token || token.length > 4096) {
      return null;
    }
    const dot = token.lastIndexOf('.');
    if (dot <= 0 || dot === token.length - 1) {
      return null;
    }
    const encoded = token.slice(0, dot);
    const signature = token.slice(dot + 1);
    if (!safeEqualText(signature, this.sign(encoded))) {
      return null;
    }

    let payload: Partial<LocalTokenPayload>;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<LocalTokenPayload>;
    } catch {
      return null;
    }

    if (
      typeof payload.k !== 'string' ||
      typeof payload.m !== 'string' ||
      (payload.d !== 'inline' && payload.d !== 'attachment') ||
      typeof payload.e !== 'number' ||
      payload.e * 1000 <= Date.now()
    ) {
      return null;
    }

    let absolutePath: string;
    try {
      absolutePath = this.resolveKey(payload.k);
    } catch {
      return null;
    }

    return {
      absolutePath,
      mimeType: payload.m,
      disposition: payload.d,
      filename: typeof payload.n === 'string' && payload.n.length > 0 ? payload.n : 'download',
    };
  }
}
