import { Global, Module } from '@nestjs/common';
import type { StorageProvider } from '@mfaa/core';
import { createStorageProvider } from '@mfaa/integrations';

import { APP_CONFIG, type AppConfig } from './config';

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

@Global()
@Module({
  providers: [
    {
      provide: STORAGE_PROVIDER,
      useFactory: (config: AppConfig): StorageProvider =>
        createStorageProvider({
          driver: config.storageDriver,
          localDir: config.localStorageDir,
          signingSecret: config.signedUrlSecret,
          publicBasePath: '/api/v1/files',
          env: process.env,
        }),
      inject: [APP_CONFIG],
    },
  ],
  exports: [STORAGE_PROVIDER],
})
export class StorageModule {}
