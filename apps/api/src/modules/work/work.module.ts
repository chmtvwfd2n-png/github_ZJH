import { Module } from '@nestjs/common';
import { WorkService, type StorageProvider } from '@mfaa/core';

import { APP_CONFIG, type AppConfig } from '../../config';
import { PrismaService } from '../../prisma.service';
import { STORAGE_PROVIDER } from '../../storage.module';
import { WorkController } from './work.controller';

@Module({
  controllers: [WorkController],
  providers: [
    {
      provide: WorkService,
      useFactory: (prisma: PrismaService, config: AppConfig, storage: StorageProvider) =>
        new WorkService(prisma, config, storage, { signedUrlTtlSeconds: config.signedUrlTtlSeconds }),
      inject: [PrismaService, APP_CONFIG, STORAGE_PROVIDER],
    },
  ],
  exports: [WorkService],
})
export class WorkModule {}
