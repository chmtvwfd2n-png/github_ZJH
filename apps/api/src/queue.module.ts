import { Global, Module } from '@nestjs/common';
import type { JobQueue } from '@mfaa/core';
import { createJobQueue } from '@mfaa/integrations';

import { APP_CONFIG, type AppConfig } from './config';
import { PrismaService } from './prisma.service';

export const JOB_QUEUE = Symbol('JOB_QUEUE');

@Global()
@Module({
  providers: [
    {
      provide: JOB_QUEUE,
      useFactory: (config: AppConfig, prisma: PrismaService): JobQueue =>
        createJobQueue({ driver: config.queueDriver, prisma, env: process.env }),
      inject: [APP_CONFIG, PrismaService],
    },
  ],
  exports: [JOB_QUEUE],
})
export class QueueModule {}
