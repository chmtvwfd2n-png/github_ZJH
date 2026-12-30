import { ERROR_CODES } from '@mfaa/contracts';
import { AppError, type StorageProvider } from '@mfaa/core';

import { OssStorageProvider, S3StorageProvider } from './cloud-storage.provider';
import { LocalStorageProvider } from './local-storage.provider';

export interface CreateStorageProviderOptions {
  driver: string;
  localDir: string;
  signingSecret: string;
  publicBasePath?: string;
  env?: Record<string, string | undefined>;
}

/** 根据 STORAGE_DRIVER 创建存储适配器；默认 local，生产预留 s3 / oss。 */
export function createStorageProvider(options: CreateStorageProviderOptions): StorageProvider {
  switch (options.driver) {
    case 'local':
      return new LocalStorageProvider({
        rootDir: options.localDir,
        signingSecret: options.signingSecret,
        ...(options.publicBasePath ? { publicBasePath: options.publicBasePath } : {}),
      });
    case 's3':
      return new S3StorageProvider(options.env ?? process.env);
    case 'oss':
      return new OssStorageProvider(options.env ?? process.env);
    default:
      throw new AppError(ERROR_CODES.STORAGE_NOT_CONFIGURED, 500, `未知的存储驱动：${options.driver}`);
  }
}
