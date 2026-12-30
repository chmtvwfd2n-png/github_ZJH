import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { MULTIPART_LIMITS } from '../src/config';

export const TEST_WEB_ORIGIN = 'http://localhost:3000';

export interface CookieJar {
  session: string;
  csrf: string;
}

export interface TestUser {
  jar: CookieJar;
  userId: string;
  workspaceId: string;
  email: string;
}

export function cookieHeader(jar: CookieJar): string {
  return `mfaa_session=${jar.session}; mfaa_csrf=${jar.csrf}`;
}

export function readSetCookies(response: request.Response): Record<string, string> {
  const raw = response.headers['set-cookie'];
  const list: string[] = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const cookies: Record<string, string> = {};
  for (const item of list) {
    const pair = item.split(';')[0];
    if (!pair) {
      continue;
    }
    const index = pair.indexOf('=');
    if (index <= 0) {
      continue;
    }
    cookies[pair.slice(0, index)] = decodeURIComponent(pair.slice(index + 1));
  }
  return cookies;
}

export async function createTestApp(): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({ trustProxy: true, routerOptions: { maxParamLength: 4096 } });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, { logger: false });
  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, { limits: { ...MULTIPART_LIMITS } });
  app.setGlobalPrefix('api');
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}-${crypto.randomUUID()}@example.com`;
}

export async function registerUser(
  app: NestFastifyApplication,
  overrides: Partial<{ email: string; password: string; nickname: string }> = {},
): Promise<TestUser> {
  const email = overrides.email ?? uniqueEmail();
  const response = await request(app.getHttpServer())
    .post('/api/v1/auth/register')
    .send({ email, password: overrides.password ?? 'Test12345!', nickname: overrides.nickname ?? '测试用户' })
    .expect(201);

  const cookies = readSetCookies(response);
  const jar: CookieJar = { session: cookies.mfaa_session ?? '', csrf: cookies.mfaa_csrf ?? '' };
  if (!jar.session || !jar.csrf) {
    throw new Error('注册响应未下发会话 Cookie 或 CSRF Cookie');
  }
  const body = response.body as {
    user: { id: string };
    workspaces: Array<{ id: string }>;
  };
  const workspaceId = body.workspaces[0]?.id;
  if (!workspaceId) {
    throw new Error('注册后未自动创建工作空间');
  }
  return { jar, userId: body.user.id, workspaceId, email };
}

export function authed(
  app: NestFastifyApplication,
  user: TestUser,
  method: 'get' | 'post' | 'patch' | 'delete',
  url: string,
): request.Test {
  const req = request(app.getHttpServer())[method](url)
    .set('Cookie', cookieHeader(user.jar))
    .set('X-CSRF-Token', user.jar.csrf)
    .set('Origin', TEST_WEB_ORIGIN);
  return req;
}
