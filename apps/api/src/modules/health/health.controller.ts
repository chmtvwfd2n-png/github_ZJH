import { Controller, Get, Inject, Res, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { StorageProvider } from '@mfaa/core';
import type { FastifyReply } from 'fastify';

import { Public } from '../../common/http';
import { APP_CONFIG, type AppConfig } from '../../config';
import { PrismaService } from '../../prisma.service';
import { STORAGE_PROVIDER } from '../../storage.module';

export interface ReadyResponse {
  status: 'ready' | 'not_ready';
  checks: { database: 'ok'; storage: 'ok' | 'not_configured' };
  engineMode: string;
  queueDriver: string;
  storageDriver: string;
}

@ApiTags('health')
@Controller()
export class HealthController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  @Public()
  @Get('health')
  health(): { status: 'ok'; timestamp: string } {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  @Public()
  @Get('ready')
  async ready(@Res({ passthrough: true }) reply: FastifyReply): Promise<ReadyResponse> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('数据库暂不可用');
    }

    const storageReady = this.storage.isConfigured();
    if (!storageReady) {
      reply.status(503);
    }
    return {
      status: storageReady ? 'ready' : 'not_ready',
      checks: { database: 'ok', storage: storageReady ? 'ok' : 'not_configured' },
      engineMode: this.config.engineMode,
      queueDriver: this.config.queueDriver,
      storageDriver: this.config.storageDriver,
    };
  }
}
