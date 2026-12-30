import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FixedWindowRateLimiter, resolveRateLimitBucket, ruleForBucket } from '../src/common/rate-limit';
import {
  API_CONTENT_SECURITY_POLICY,
  API_HSTS_VALUE,
  API_PERMISSIONS_POLICY,
  buildApiSecurityHeaders,
} from '../src/common/security-headers';
import { createTestApp } from './helpers';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;

async function withEnv<T>(overrides: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(overrides)) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

function expectSecurityHeaders(headers: Record<string, unknown>, options: { strictTransport?: boolean } = {}): void {
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['permissions-policy']).toBe(API_PERMISSIONS_POLICY);
  expect(headers['cross-origin-resource-policy']).toBe('same-origin');
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  expect(headers['x-powered-by']).toBeUndefined();
  if (options.strictTransport) {
    expect(headers['strict-transport-security']).toBe(API_HSTS_VALUE);
  } else {
    expect(headers['strict-transport-security']).toBeUndefined();
  }
}

describe('限流规则辅助函数与 FixedWindowRateLimiter', () => {
  it('按请求方法与路径划分限流桶：登录/注册/演示登录为 auth，签名文件为 files，其余为 global，健康检查与 OPTIONS 不计入', () => {
    expect(resolveRateLimitBucket('POST', '/api/v1/auth/login')).toBe('auth');
    expect(resolveRateLimitBucket('post', '/api/v1/auth/register')).toBe('auth');
    expect(resolveRateLimitBucket('POST', '/api/v1/auth/demo-login')).toBe('auth');
    expect(resolveRateLimitBucket('GET', '/api/v1/auth/login')).toBe('global');
    expect(resolveRateLimitBucket('POST', '/api/v1/auth/logout')).toBe('global');
    expect(resolveRateLimitBucket('GET', '/api/v1/auth/me')).toBe('global');
    expect(resolveRateLimitBucket('POST', '/api/v1/workspaces/abc/jobs')).toBe('global');
    expect(resolveRateLimitBucket('GET', '/api/v1/files/token-abc')).toBe('files');
    expect(resolveRateLimitBucket('GET', '/api/v1/plans')).toBe('global');
    expect(resolveRateLimitBucket('GET', '/api/health')).toBeNull();
    expect(resolveRateLimitBucket('GET', '/api/ready')).toBeNull();
    expect(resolveRateLimitBucket('OPTIONS', '/api/v1/auth/login')).toBeNull();
    expect(resolveRateLimitBucket('GET', '/some/other/path')).toBeNull();
  });

  it('按配置选择桶规则', () => {
    const config = { enabled: true, windowMs: 60_000, globalMax: 300, authWindowMs: 300_000, authMax: 20, filesMax: 1200 };
    expect(ruleForBucket('auth', config)).toEqual({ max: 20, windowMs: 300_000 });
    expect(ruleForBucket('files', config)).toEqual({ max: 1200, windowMs: 60_000 });
    expect(ruleForBucket('global', config)).toEqual({ max: 300, windowMs: 60_000 });
  });

  it('固定窗口计数：达到上限后拒绝并返回重置秒数，窗口到期后重新计数，不同 key 互不影响', () => {
    let now = 1_000_000;
    const limiter = new FixedWindowRateLimiter({ now: () => now });
    const rule = { max: 2, windowMs: 10_000 };
    expect(limiter.consume('a', rule)).toMatchObject({ allowed: true, limit: 2, remaining: 1, retryAfterSeconds: 0, resetAt: 1_010_000 });
    expect(limiter.consume('a', rule)).toMatchObject({ allowed: true, remaining: 0 });
    expect(limiter.consume('a', rule)).toMatchObject({ allowed: false, remaining: 0 });
    const rejected = limiter.consume('a', rule);
    expect(rejected.allowed).toBe(false);
    expect(rejected.retryAfterSeconds).toBe(10);
    // 其他 key 不受影响
    expect(limiter.consume('b', rule)).toMatchObject({ allowed: true, remaining: 1 });
    // 窗口过半时拒绝仍返回向上取整的剩余秒数
    now += 4_500;
    expect(limiter.consume('a', rule).retryAfterSeconds).toBe(6);
    // 窗口到期后重新计数
    now += 5_500;
    expect(limiter.consume('a', rule)).toMatchObject({ allowed: true, remaining: 1 });
    expect(limiter.size).toBe(2);
    limiter.reset();
    expect(limiter.size).toBe(0);
  });

  it('key 数量上限：超出 maxKeys 时淘汰过期项与最早插入项，内存不会无限增长', () => {
    let now = 1_000;
    const limiter = new FixedWindowRateLimiter({ maxKeys: 3, now: () => now });
    const rule = { max: 1, windowMs: 1_000 };
    limiter.consume('k1', rule);
    limiter.consume('k2', rule);
    limiter.consume('k3', rule);
    expect(limiter.size).toBe(3);
    limiter.consume('k4', rule);
    expect(limiter.size).toBe(3);
    // k1 被淘汰后视为新 key，重新计数
    expect(limiter.consume('k1', rule)).toMatchObject({ allowed: true });
    // 时间流逝后过期项被清理
    now += 5_000;
    limiter.consume('k9', rule);
    expect(limiter.size).toBeLessThanOrEqual(3);
  });
});

describe('API 安全响应头', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('buildApiSecurityHeaders：JSON 接口带严格 CSP 与 no-store；签名文件不带文档级 CSP 与 no-store；仅生产 + HTTPS 下发 HSTS', () => {
    const dev = { nodeEnv: 'development' as const, secureCookies: false };
    const json = buildApiSecurityHeaders(dev, '/api/v1/auth/me');
    expect(json['Content-Security-Policy']).toBe(API_CONTENT_SECURITY_POLICY);
    expect(json['Cache-Control']).toBe('no-store');
    expect(json['Strict-Transport-Security']).toBeUndefined();
    const file = buildApiSecurityHeaders(dev, '/api/v1/files/token');
    expect(file['Content-Security-Policy']).toBeUndefined();
    expect(file['Cache-Control']).toBeUndefined();
    expect(file['X-Content-Type-Options']).toBe('nosniff');
    expect(file['Cross-Origin-Resource-Policy']).toBe('same-origin');
    const prod = buildApiSecurityHeaders({ nodeEnv: 'production', secureCookies: true }, '/api/health');
    expect(prod['Strict-Transport-Security']).toBe(API_HSTS_VALUE);
    const prodHttp = buildApiSecurityHeaders({ nodeEnv: 'production', secureCookies: false }, '/api/health');
    expect(prodHttp['Strict-Transport-Security']).toBeUndefined();
  });

  it('公开接口与健康检查响应带安全响应头（测试环境不下发 HSTS）', async () => {
    const health = await request(app.getHttpServer()).get('/api/health').expect(200);
    expectSecurityHeaders(health.headers);
    expect(health.headers['content-security-policy']).toBe(API_CONTENT_SECURITY_POLICY);
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.headers['x-ratelimit-limit']).toBeUndefined();

    const plans = await request(app.getHttpServer()).get('/api/v1/plans').expect(200);
    expectSecurityHeaders(plans.headers);
    expect(plans.headers['content-security-policy']).toBe(API_CONTENT_SECURITY_POLICY);
    expect(plans.headers['x-ratelimit-limit']).toBe('100000');
  });

  it('错误响应（未认证 401 / 不存在路由 404 / 非法签名文件 403）同样带安全响应头', async () => {
    const unauthorized = await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    expect(unauthorized.body.error.code).toBe('UNAUTHENTICATED');
    expectSecurityHeaders(unauthorized.headers);
    expect(unauthorized.headers['content-security-policy']).toBe(API_CONTENT_SECURITY_POLICY);
    expect(unauthorized.headers['cache-control']).toBe('no-store');

    const missing = await request(app.getHttpServer()).get('/api/v1/not-a-real-route').expect(404);
    expectSecurityHeaders(missing.headers);
    expect(missing.headers['cache-control']).toBe('no-store');

    const badFile = await request(app.getHttpServer()).get('/api/v1/files/not-a-valid-token');
    expect(badFile.status).toBeGreaterThanOrEqual(400);
    expectSecurityHeaders(badFile.headers);
    expect(badFile.headers['content-security-policy']).toBeUndefined();
  });
});

describe('限流（集成）', () => {
  it('auth 桶：同一 IP 超过 RATE_LIMIT_AUTH_MAX 次登录尝试后返回 429 RATE_LIMITED，带 Retry-After 与 X-RateLimit-*，不同 IP 独立计数，且不影响其他接口与健康检查', async () => {
    await withEnv(
      { RATE_LIMIT_AUTH_MAX: '3', RATE_LIMIT_AUTH_WINDOW_SECONDS: '60', RATE_LIMIT_GLOBAL_MAX: '1000' },
      async () => {
        const app = await createTestApp();
        try {
          const server = app.getHttpServer();
          const wrongLogin = (ip?: string) => {
            const req = request(server).post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: 'WrongPass123!' });
            return ip ? req.set('X-Forwarded-For', ip) : req;
          };

          const first = await wrongLogin().expect(401);
          expect(first.body.error.code).toBe('INVALID_CREDENTIALS');
          expect(first.headers['x-ratelimit-limit']).toBe('3');
          expect(first.headers['x-ratelimit-remaining']).toBe('2');
          expect(first.headers['x-ratelimit-reset']).toMatch(/^\d+$/);
          expectSecurityHeaders(first.headers);

          const second = await wrongLogin().expect(401);
          expect(second.headers['x-ratelimit-remaining']).toBe('1');
          const third = await wrongLogin().expect(401);
          expect(third.headers['x-ratelimit-remaining']).toBe('0');

          // 第 4 次：同一 IP 超限
          const blocked = await wrongLogin().expect(429);
          expect(blocked.body.error.code).toBe('RATE_LIMITED');
          expect(blocked.body.error.message).toContain('操作过于频繁');
          expect(blocked.body.error.details).toEqual({ retryAfterSeconds: expect.any(Number) });
          expect(blocked.body.error.details.retryAfterSeconds).toBeGreaterThanOrEqual(1);
          expect(blocked.body.error.details.retryAfterSeconds).toBeLessThanOrEqual(60);
          expect(blocked.headers['retry-after']).toBe(String(blocked.body.error.details.retryAfterSeconds));
          expect(blocked.headers['x-ratelimit-limit']).toBe('3');
          expect(blocked.headers['x-ratelimit-remaining']).toBe('0');
          expect(blocked.headers['content-security-policy']).toBe(API_CONTENT_SECURITY_POLICY);
          expectSecurityHeaders(blocked.headers);

          // 注册与演示登录共用同一 auth 桶：同一 IP 在窗口内同样被拦截
          const registerBlocked = await request(server)
            .post('/api/v1/auth/register')
            .send({ email: `rl-${crypto.randomUUID()}@example.com`, password: 'Test12345!', nickname: '限流用户' })
            .expect(429);
          expect(registerBlocked.body.error.code).toBe('RATE_LIMITED');
          const demoBlocked = await request(server).post('/api/v1/auth/demo-login').expect(429);
          expect(demoBlocked.body.error.code).toBe('RATE_LIMITED');

          // 其他 IP 独立计数，不受影响
          const otherIp = await wrongLogin('203.0.113.9').expect(401);
          expect(otherIp.headers['x-ratelimit-remaining']).toBe('2');

          // 同一 IP 的非 auth 接口（global 桶）与健康检查不受 auth 桶影响
          const plans = await request(server).get('/api/v1/plans').expect(200);
          expect(plans.headers['x-ratelimit-limit']).toBe('1000');
          const health = await request(server).get('/api/health').expect(200);
          expect(health.headers['x-ratelimit-limit']).toBeUndefined();
        } finally {
          await app.close();
        }
      },
    );
  });

  it('global 桶：非 auth 接口超过 RATE_LIMIT_GLOBAL_MAX 后返回 429；签名文件桶独立；健康检查不计入', async () => {
    await withEnv(
      { RATE_LIMIT_GLOBAL_MAX: '2', RATE_LIMIT_WINDOW_SECONDS: '30', RATE_LIMIT_AUTH_MAX: '100', RATE_LIMIT_FILES_MAX: '100' },
      async () => {
        const app = await createTestApp();
        try {
          const server = app.getHttpServer();
          const first = await request(server).get('/api/v1/plans').expect(200);
          expect(first.headers['x-ratelimit-limit']).toBe('2');
          expect(first.headers['x-ratelimit-remaining']).toBe('1');
          await request(server).get('/api/v1/plans').expect(200);
          const blocked = await request(server).get('/api/v1/plans').expect(429);
          expect(blocked.body.error.code).toBe('RATE_LIMITED');
          expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
          expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(30);

          // 其他已注册接口（包括需要登录的接口）共用 global 桶：限流先于会话认证执行，未登录也直接 429
          const meBlocked = await request(server).get('/api/v1/auth/me').expect(429);
          expect(meBlocked.body.error.code).toBe('RATE_LIMITED');
          expect(Number(meBlocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);

          // 签名文件桶独立，不因 global 耗尽而被 429（无 token 路由返回 4xx 业务错误）
          const file = await request(server).get('/api/v1/files/not-a-valid-token');
          expect(file.status).not.toBe(429);
          expect(file.headers['x-ratelimit-limit']).toBe('100');

          // 健康检查不计入限流
          await request(server).get('/api/health').expect(200);
          await request(server).get('/api/ready').expect(200);
        } finally {
          await app.close();
        }
      },
    );
  });

  it('RATE_LIMIT_ENABLED=false 时关闭限流', async () => {
    await withEnv({ RATE_LIMIT_ENABLED: 'false', RATE_LIMIT_AUTH_MAX: '1', RATE_LIMIT_GLOBAL_MAX: '1' }, async () => {
      const app = await createTestApp();
      try {
        const server = app.getHttpServer();
        const login = () =>
          request(server).post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: 'WrongPass123!' });
        const first = await login().expect(401);
        const second = await login().expect(401);
        expect(first.headers['x-ratelimit-limit']).toBeUndefined();
        expect(second.headers['x-ratelimit-limit']).toBeUndefined();
        await request(server).get('/api/v1/plans').expect(200);
        await request(server).get('/api/v1/plans').expect(200);
        // 安全响应头仍然生效
        expectSecurityHeaders(second.headers);
      } finally {
        await app.close();
      }
    });
  });
});
