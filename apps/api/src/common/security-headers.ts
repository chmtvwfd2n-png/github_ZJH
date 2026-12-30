import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance } from 'fastify';

import { APP_CONFIG, type AppConfig } from '../config';

/**
 * API 响应的内容安全策略：API 只返回 JSON 与媒体文件，不允许加载任何子资源或被嵌入。
 * （签名文件路由 /api/v1/files/* 为媒体响应，不附加文档级 CSP，由 nosniff + CORP + Content-Disposition 保护）
 */
export const API_CONTENT_SECURITY_POLICY =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/** 仅在 HTTPS/生产（secureCookies=true）时下发 HSTS；本地 HTTP 开发与测试不下发 */
export const API_HSTS_VALUE = 'max-age=15552000; includeSubDomains';

export const API_PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';

type SecurityHeaderConfig = Pick<AppConfig, 'nodeEnv' | 'secureCookies'>;

/** 计算单个 API 响应应附加的安全响应头（不覆盖路由已设置的同名头，Cache-Control 仅作缺省值） */
export function buildApiSecurityHeaders(config: SecurityHeaderConfig, path: string): Record<string, string> {
  const isSignedFile = path.startsWith('/api/v1/files/');
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': API_PERMISSIONS_POLICY,
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
  if (!isSignedFile) {
    headers['Content-Security-Policy'] = API_CONTENT_SECURITY_POLICY;
    headers['Cache-Control'] = 'no-store';
  }
  if (config.nodeEnv === 'production' && config.secureCookies) {
    headers['Strict-Transport-Security'] = API_HSTS_VALUE;
  }
  return headers;
}

/**
 * 在 Fastify 根实例上注册 onSend 钩子，为所有响应补充安全响应头（含错误响应与未匹配路由的 404）。
 * Cache-Control 仅在响应未自带时补 no-store（签名文件路由自带的 private, max-age=60 保持不变）。
 */
export function registerApiSecurityHeaders(instance: FastifyInstance, config: SecurityHeaderConfig): void {
  instance.addHook('onSend', async (request, reply, payload) => {
    const path = (request.url ?? '').split('?')[0] ?? '';
    const headers = buildApiSecurityHeaders(config, path);
    for (const [name, value] of Object.entries(headers)) {
      if (name === 'Cache-Control') {
        if (!reply.hasHeader(name)) {
          reply.header(name, value);
        }
      } else {
        reply.header(name, value);
      }
    }
    return payload;
  });
}

/** 在模块初始化（路由注册与 ready 之前）为当前 Fastify 实例注册安全响应头 */
@Injectable()
export class SecurityHeadersRegistrar implements OnModuleInit {
  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    const instance = this.adapterHost.httpAdapter?.getInstance<FastifyInstance>();
    if (instance && typeof instance.addHook === 'function') {
      registerApiSecurityHeaders(instance, this.config);
    }
  }
}
