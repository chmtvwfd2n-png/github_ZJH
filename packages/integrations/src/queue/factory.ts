import { ERROR_CODES } from '@mfaa/contracts';
import { AppError, type JobQueue } from '@mfaa/core';
import type { PrismaClient } from '@mfaa/db';

import { BullMqJobQueue } from './bullmq-job-queue';
import { DbJobQueue } from './db-job-queue';

export interface CreateJobQueueOptions {
  driver: string;
  prisma: PrismaClient;
  env?: Record<string, string | undefined>;
}

/** 根据 QUEUE_DRIVER 创建队列适配器：默认 db（数据库轮询），redis 为 BullMQ 骨架。 */
export function createJobQueue(options: CreateJobQueueOptions): JobQueue {
  switch (options.driver) {
    case 'db':
      return new DbJobQueue(options.prisma);
    case 'redis':
      return new BullMqJobQueue(options.env ?? process.env);
    default:
      throw new AppError(ERROR_CODES.QUEUE_NOT_CONFIGURED, 500, `未知的队列驱动：${options.driver}`);
  }
}
