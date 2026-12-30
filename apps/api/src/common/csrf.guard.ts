import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { errors, safeEqualString } from '@mfaa/core';
import type { FastifyRequest } from 'fastify';

import { APP_CONFIG, type AppConfig } from '../config';
import { type AuthenticatedRequest, CSRF_COOKIE } from './http';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF 防护（双层）：
 * 1) 任何带 Origin 的写请求，Origin 必须在 WEB_ORIGIN 白名单内；
 * 2) 一旦存在 mfaa_csrf Cookie，写请求必须携带一致的 X-CSRF-Token 头（double-submit）。
 * 配合 Session Cookie 的 SameSite=Lax，阻止跨站写操作。
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (SAFE_METHODS.has(request.method.toUpperCase())) {
      return true;
    }

    const origin = request.headers.origin;
    if (typeof origin === 'string' && origin !== this.config.webOrigin) {
      throw errors.forbidden('请求来源不被允许');
    }

    const cookieValue = request.cookies?.[CSRF_COOKIE];
    if (cookieValue) {
      const rawHeader = request.headers['x-csrf-token'];
      const headerValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
      if (!headerValue || !safeEqualString(headerValue, cookieValue)) {
        throw errors.forbidden('安全校验失败，请刷新页面后重试');
      }
    }
    return true;
  }
}

export function readRequestId(request: FastifyRequest): string {
  return request.id ? String(request.id) : '';
}
