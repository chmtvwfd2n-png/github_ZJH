import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';

import { AuthGuard } from './common/auth.guard';
import { CsrfGuard } from './common/csrf.guard';
import { AllExceptionsFilter } from './common/exception.filter';
import { LoggingInterceptor } from './common/logging.interceptor';
import { RateLimitGuard } from './common/rate-limit';
import { SecurityHeadersRegistrar } from './common/security-headers';
import { ConfigModule } from './config.module';
import { AssetModule } from './modules/asset/asset.module';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { JobModule } from './modules/job/job.module';
import { WorkModule } from './modules/work/work.module';
import { WorkspaceModule } from './modules/workspace/workspace.module';
import { PrismaModule } from './prisma.module';
import { QueueModule } from './queue.module';
import { StorageModule } from './storage.module';

@Module({
  imports: [ConfigModule, PrismaModule, StorageModule, QueueModule, AuthModule, WorkspaceModule, AssetModule, JobModule, WorkModule, HealthModule],
  providers: [
    // 安全响应头（Fastify onSend 钩子）注册器
    SecurityHeadersRegistrar,
    // 顺序重要：先限流，再做 CSRF / 来源校验，最后做会话认证
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
  ],
})
export class AppModule {}
