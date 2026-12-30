import { Module } from '@nestjs/common';
import { AssetService, type StorageProvider } from '@mfaa/core';

import { APP_CONFIG, type AppConfig } from '../../config';
import { PrismaService } from '../../prisma.service';
import { STORAGE_PROVIDER } from '../../storage.module';
import { AssetController } from './asset.controller';
import { FileController } from './file.controller';

@Module({
  controllers: [AssetController, FileController],
  providers: [
    {
      provide: AssetService,
      useFactory: (prisma: PrismaService, storage: StorageProvider, config: AppConfig) =>
        new AssetService(prisma, storage, config, {
          maxImageBytes: config.maxImageBytes,
          maxAudioBytes: config.maxAudioBytes,
          maxVideoBytes: config.maxVideoBytes,
          maxAssetsPerWorkspace: config.maxAssetsPerWorkspace,
          signedUrlTtlSeconds: config.signedUrlTtlSeconds,
        }),
      inject: [PrismaService, STORAGE_PROVIDER, APP_CONFIG],
    },
  ],
  exports: [AssetService],
})
export class AssetModule {}
