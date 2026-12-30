import { type CallHandler, type ExecutionContext, HttpException, Inject, Injectable, Logger, type NestInterceptor } from '@nestjs/common';
import { isAppError } from '@mfaa/core';
import type { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

import { APP_CONFIG, type AppConfig } from '../config';
import type { AuthenticatedRequest } from './http';

/**
 * 结构化访问日志：只记录请求元数据、用户 ID、状态与耗时，绝不记录请求体、Cookie、Token 或提示词原文。
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http' || this.config.nodeEnv === 'test') {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const startedAt = Date.now();

    const write = (error?: unknown, statusCode?: number): void => {
      let status = statusCode ?? 200;
      if (error) {
        if (isAppError(error)) {
          status = error.status;
        } else if (error instanceof HttpException) {
          status = error.getStatus();
        } else {
          status = 500;
        }
      }
      this.logger.log(
        JSON.stringify({
          event: 'http.request',
          requestId: request.id ? String(request.id) : null,
          method: request.method,
          path: String(request.url).split('?')[0],
          status,
          durationMs: Date.now() - startedAt,
          userId: request.auth?.user.id ?? null,
        }),
      );
    };

    return next.handle().pipe(
      tap({
        next: () => write(),
        error: (error: unknown) => write(error),
      }),
    );
  }
}
