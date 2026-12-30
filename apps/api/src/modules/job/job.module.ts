import { Module } from '@nestjs/common';
import { JobService, type JobQueue, type StorageProvider } from '@mfaa/core';

import { APP_CONFIG, type AppConfig } from '../../config';
import { PrismaService } from '../../prisma.service';
import { JOB_QUEUE } from '../../queue.module';
import { STORAGE_PROVIDER } from '../../storage.module';
import { JobController } from './job.controller';

@Module({
  controllers: [JobController],
  providers: [
    {
      provide: JobService,
      useFactory: (prisma: PrismaService, config: AppConfig, queue: JobQueue, storage: StorageProvider) =>
        new JobService(
          prisma,
          config,
          queue,
          {
            leaseTimeoutMs: config.jobLeaseTimeoutMs,
            maxAttempts: config.jobMaxAttempts,
            internalToolsEnabled: config.internalToolsEnabled,
            maxAssetsPerWorkspace: config.maxAssetsPerWorkspace,
            resultUrlTtlSeconds: config.signedUrlTtlSeconds,
          },
          storage,
        ),
      inject: [PrismaService, APP_CONFIG, JOB_QUEUE, STORAGE_PROVIDER],
    },
  ],
  exports: [JobService],
})
export class JobModule {}
