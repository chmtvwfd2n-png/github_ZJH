import { type ExecutionContext, Inject, Injectable, type CanActivate } from '@nestjs/common';
import { ERROR_CODES } from '@mfaa/contracts';
import { AppError } from '@mfaa/core';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { APP_CONFIG, type AppConfig, type AppRateLimitConfig } from '../config';

export type RateLimitBucket = 'auth' | 'files' | 'global';

export interface RateLimitRule {
  max: number;
  windowMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** 仅在拒绝时有意义：距离窗口重置的秒数（≥1） */
  retryAfterSeconds: number;
  resetAt: number;
}

/** 进程内固定窗口计数器：同一 key 在窗口内最多 rule.max 次；窗口到期后重新计数。 */
export class FixedWindowRateLimiter {
  private readonly entries = new Map<string, { count: number; resetAt: number }>();
  private readonly maxKeys: number;
  private readonly now: () => number;
  private opsSinceSweep = 0;

  constructor(options: { maxKeys?: number; now?: () => number } = {}) {
    this.maxKeys = Math.max(1, options.maxKeys ?? 10_000);
    this.now = options.now ?? (() => Date.now());
  }

  consume(key: string, rule: RateLimitRule): RateLimitDecision {
    const now = this.now();
    this.opsSinceSweep += 1;
    if (this.opsSinceSweep >= 500) {
      this.opsSinceSweep = 0;
      this.sweep(now);
    }
    let entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      if (!entry) {
        if (this.entries.size >= this.maxKeys) {
          this.sweep(now);
          if (this.entries.size >= this.maxKeys) {
            // 仍然满额：淘汰最早插入的 key（Map 按插入顺序迭代），防止内存无限增长
            const oldest = this.entries.keys().next().value;
            if (oldest !== undefined) {
              this.entries.delete(oldest);
            }
          }
        }
        entry = { count: 0, resetAt: now + rule.windowMs };
        this.entries.set(key, entry);
      } else {
        // 已过期但仍在表中：原地重置（保留插入顺序）
        entry.count = 0;
        entry.resetAt = now + rule.windowMs;
      }
    }
    if (entry.count >= rule.max) {
      return {
        allowed: false,
        limit: rule.max,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
        resetAt: entry.resetAt,
      };
    }
    entry.count += 1;
    return {
      allowed: true,
      limit: rule.max,
      remaining: Math.max(0, rule.max - entry.count),
      retryAfterSeconds: 0,
      resetAt: entry.resetAt,
    };
  }

  private sweep(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) {
        this.entries.delete(key);
      }
    }
  }

  get size(): number {
    return this.entries.size;
  }

  reset(): void {
    this.entries.clear();
  }
}

const AUTH_WRITE_PATHS = new Set(['/api/v1/auth/login', '/api/v1/auth/register', '/api/v1/auth/demo-login']);
const HEALTH_PATHS = new Set(['/api/health', '/api/ready', '/api']);

/**
 * 根据请求方法与路径选择限流桶：
 * - auth：POST 登录 / 注册 / 演示登录（严格，按 IP）
 * - files：短时签名文件（独立较高额度，避免图库/视频加载误伤）
 * - global：其余 /api/* 接口（健康检查与预检 OPTIONS 不计入）
 */
export function resolveRateLimitBucket(method: string, path: string): RateLimitBucket | null {
  const upper = method.toUpperCase();
  if (upper === 'OPTIONS') {
    return null;
  }
  if (!path.startsWith('/api/') && path !== '/api') {
    return null;
  }
  if (HEALTH_PATHS.has(path)) {
    return null;
  }
  if (upper === 'POST' && AUTH_WRITE_PATHS.has(path)) {
    return 'auth';
  }
  if (path.startsWith('/api/v1/files/')) {
    return 'files';
  }
  return 'global';
}

export function ruleForBucket(bucket: RateLimitBucket, config: AppRateLimitConfig): RateLimitRule {
  switch (bucket) {
    case 'auth':
      return { max: config.authMax, windowMs: config.authWindowMs };
    case 'files':
      return { max: config.filesMax, windowMs: config.windowMs };
    case 'global':
      return { max: config.globalMax, windowMs: config.windowMs };
  }
}

/**
 * 全局限流守卫（第一个 APP_GUARD，先于 CSRF 与会话认证执行）：
 * - 进程内固定窗口计数，key 为「桶:客户端 IP」（request.ip，配合 Fastify trustProxy 读取 X-Forwarded-For）
 * - 超限返回 429 RATE_LIMITED（统一错误结构），并带 Retry-After 与 X-RateLimit-* 响应头
 * - 配置 RATE_LIMIT_ENABLED=false 可关闭；多实例部署时内存计数不共享，需要替换为 Redis 等共享存储
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly limiter = new FixedWindowRateLimiter();

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const settings = this.config.rateLimit;
    if (!settings.enabled) {
      return true;
    }
    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const url = request.url ?? '';
    const path = url.split('?')[0] ?? '';
    const bucket = resolveRateLimitBucket(request.method ?? 'GET', path);
    if (!bucket) {
      return true;
    }
    const rule = ruleForBucket(bucket, settings);
    const ip = request.ip || 'unknown';
    const decision = this.limiter.consume(`${bucket}:${ip}`, rule);
    reply.header('X-RateLimit-Limit', String(decision.limit));
    reply.header('X-RateLimit-Remaining', String(decision.remaining));
    reply.header('X-RateLimit-Reset', String(Math.ceil(decision.resetAt / 1000)));
    if (!decision.allowed) {
      reply.header('Retry-After', String(decision.retryAfterSeconds));
      throw new AppError(
        ERROR_CODES.RATE_LIMITED,
        429,
        `操作过于频繁，请在 ${decision.retryAfterSeconds} 秒后重试`,
        { retryAfterSeconds: decision.retryAfterSeconds },
      );
    }
    return true;
  }
}
