import { DEMO_ACCOUNT } from '@mfaa/contracts';
import { AuthService, type CoreConfig } from '@mfaa/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/prisma.service';
import {
  authed,
  cookieHeader,
  createTestApp,
  readSetCookies,
  registerUser,
  TEST_WEB_ORIGIN,
  uniqueEmail,
} from './helpers';

let app: NestFastifyApplication;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(async () => {
  await app.close();
});

describe('健康检查', () => {
  it('health 与 ready 可用，且不泄露任何密钥', async () => {
    const health = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(health.body).toMatchObject({ status: 'ok' });

    const ready = await request(app.getHttpServer()).get('/api/ready').expect(200);
    expect(ready.body).toMatchObject({
      status: 'ready',
      checks: { database: 'ok' },
      engineMode: 'mock',
      queueDriver: 'db',
      storageDriver: 'local',
    });
    expect(JSON.stringify(ready.body)).not.toContain(process.env.PRIVACY_PEPPER ?? '__none__');
  });
});

describe('注册、登录与会话', () => {
  it('注册后自动创建个人工作空间、订阅、额度账户与赠送流水', async () => {
    const user = await registerUser(app, { email: uniqueEmail('register'), nickname: '小艾' });

    const me = await authed(app, user, 'get', '/api/v1/auth/me').expect(200);
    expect(me.body.user.nickname).toBe('小艾');
    expect(me.body.user.email).toBe(user.email);
    expect(me.body.meta).toMatchObject({ engineMode: 'mock', demoMode: true });
    expect(me.body.workspaces).toHaveLength(1);
    expect(me.body.workspaces[0]).toMatchObject({
      id: user.workspaceId,
      role: 'OWNER',
      creditsAvailable: 200,
      plan: { code: 'free', monthlyCredits: 200 },
    });

    const ledger = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/ledger`).expect(200);
    expect(ledger.body.items).toHaveLength(1);
    expect(ledger.body.items[0]).toMatchObject({ type: 'GRANT', amount: 200, balanceAfter: 200 });

    const usage = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/usage`).expect(200);
    expect(usage.body).toMatchObject({
      creditsAvailable: 200,
      storageUsedBytes: 0,
      storageQuotaBytes: 1024 * 1024 * 1024,
      assetCount: 0,
      workCount: 0,
      jobCount: 0,
    });

    const sessions = await authed(app, user, 'get', '/api/v1/auth/sessions').expect(200);
    expect(sessions.body.items).toHaveLength(1);
    expect(sessions.body.items[0].isCurrent).toBe(true);
    expect(JSON.stringify(sessions.body)).not.toContain(user.jar.session);
  });

  it('重复邮箱注册返回 409 EMAIL_TAKEN；错误密码登录返回 401 且不区分账号是否存在', async () => {
    const user = await registerUser(app, { email: uniqueEmail('dup') });

    const duplicate = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: user.email.toUpperCase(), password: 'Another123', nickname: '重复' })
      .expect(409);
    expect(duplicate.body.error.code).toBe('EMAIL_TAKEN');

    const wrongPassword = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'WrongPass123' })
      .expect(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');

    const unknownEmail = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: uniqueEmail('nobody'), password: 'WrongPass123' })
      .expect(401);
    expect(unknownEmail.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownEmail.body.error.message).toBe(wrongPassword.body.error.message);

    const ok = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: `  ${user.email.toUpperCase()}  `, password: 'Test12345!' })
      .expect(200);
    const cookies = readSetCookies(ok);
    expect(cookies.mfaa_session).toBeTruthy();
    expect(cookies.mfaa_csrf).toBeTruthy();
    expect(cookies.mfaa_csrf).not.toBe(user.jar.csrf);
  });

  it('写请求缺少或伪造 CSRF Token、或 Origin 不在白名单时被拒绝', async () => {
    const user = await registerUser(app, { email: uniqueEmail('csrf') });

    const noCsrf = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Cookie', cookieHeader(user.jar))
      .set('Origin', TEST_WEB_ORIGIN)
      .send({ nickname: '未授权修改' })
      .expect(403);
    expect(noCsrf.body.error.code).toBe('FORBIDDEN');

    const badCsrf = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Cookie', cookieHeader(user.jar))
      .set('Origin', TEST_WEB_ORIGIN)
      .set('X-CSRF-Token', 'forged-token')
      .send({ nickname: '未授权修改' })
      .expect(403);
    expect(badCsrf.body.error.code).toBe('FORBIDDEN');

    const badOrigin = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Cookie', cookieHeader(user.jar))
      .set('Origin', 'https://evil.example.com')
      .set('X-CSRF-Token', user.jar.csrf)
      .send({ nickname: '未授权修改' })
      .expect(403);
    expect(badOrigin.body.error.code).toBe('FORBIDDEN');

    const ok = await authed(app, user, 'patch', '/api/v1/me').send({ nickname: '已授权修改' }).expect(200);
    expect(ok.body.user.nickname).toBe('已授权修改');
  });

  it('未登录访问受保护资源返回 401；非法参数返回 400 统一错误结构', async () => {
    const unauth = await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    expect(unauth.body.error).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(typeof unauth.body.error.requestId).toBe('string');

    const badRegister = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: '123', nickname: '' })
      .expect(400);
    expect(badRegister.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(badRegister.body.error.details)).toBe(true);
  });

  it('吊销当前会话后，旧 Cookie 立即失效且不能继续访问', async () => {
    const user = await registerUser(app, { email: uniqueEmail('session') });
    const secondLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'Test12345!' })
      .expect(200);
    const secondCookies = readSetCookies(secondLogin);
    const secondJar = { session: secondCookies.mfaa_session ?? '', csrf: secondCookies.mfaa_csrf ?? '' };

    const sessions = await authed(app, user, 'get', '/api/v1/auth/sessions').expect(200);
    expect(sessions.body.items).toHaveLength(2);
    const current = sessions.body.items.find((s: { isCurrent: boolean }) => s.isCurrent);
    expect(current).toBeTruthy();

    const revoked = await authed(app, user, 'delete', `/api/v1/auth/sessions/${current.id}`).expect(200);
    expect(revoked.body.revokedCurrent).toBe(true);

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookieHeader(user.jar))
      .expect(401);

    // 另一个会话不受影响
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookieHeader(secondJar))
      .expect(200);

    // 用户 A 的另一个有效会话，不能吊销用户 B 的会话
    const other = await registerUser(app, { email: uniqueEmail('other') });
    const otherSessions = await authed(app, other, 'get', '/api/v1/auth/sessions').expect(200);
    const userWithSecondSession = { ...user, jar: secondJar };
    await authed(app, userWithSecondSession, 'delete', `/api/v1/auth/sessions/${otherSessions.body.items[0].id}`).expect(404);
  });

  it('演示账号可一键登录并获得演示工作空间与初始额度', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/auth/demo-login').expect(200);
    const cookies = readSetCookies(response);
    const jar = { session: cookies.mfaa_session ?? '', csrf: cookies.mfaa_csrf ?? '' };
    const user = { jar, userId: response.body.user.id, workspaceId: response.body.workspaces[0].id, email: response.body.user.email };

    expect(response.body.user.email).toBe(DEMO_ACCOUNT.email);
    expect(response.body.workspaces[0].name).toBe(DEMO_ACCOUNT.workspaceName);
    expect(response.body.workspaces[0].creditsAvailable).toBe(200);

    const ledger = await authed(app, user, 'get', `/api/v1/workspaces/${user.workspaceId}/ledger`).expect(200);
    expect(ledger.body.items[0]).toMatchObject({ type: 'GRANT', amount: 200 });

    // DEMO_MODE=false 时同一服务必须拒绝演示登录
    const service = app.get(AuthService);
    const prisma = app.get(PrismaService);
    const disabledConfig: CoreConfig = {
      demoMode: false,
      sessionTtlDays: 30,
      privacyPepper: 'test-pepper-123456',
      engineMode: 'mock',
      queueDriver: 'db',
      storageDriver: 'local',
    };
    const disabledService = new AuthService(prisma, disabledConfig);
    expect(service).toBeInstanceOf(AuthService);
    await expect(disabledService.demoLogin({})).rejects.toMatchObject({ code: 'DEMO_DISABLED', status: 403 });
  });

  it('退出登录后会话失效；微信登录占位返回 501，不伪造授权', async () => {
    const user = await registerUser(app, { email: uniqueEmail('logout') });
    await authed(app, user, 'post', '/api/v1/auth/logout').expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', cookieHeader(user.jar))
      .expect(401);

    const wechat = await request(app.getHttpServer()).get('/api/v1/auth/oauth/wechat/start').expect(501);
    expect(wechat.body.error.code).toBe('WECHAT_NOT_CONFIGURED');
  });
});

describe('工作空间权限与隔离', () => {
  it('用户 B 无法读取或修改用户 A 的任何工作空间资源，也看不到对方工作空间', async () => {
    const alice = await registerUser(app, { email: uniqueEmail('alice'), nickname: 'Alice' });
    const bob = await registerUser(app, { email: uniqueEmail('bob'), nickname: 'Bob' });

    const bobMe = await authed(app, bob, 'get', '/api/v1/auth/me').expect(200);
    expect(bobMe.body.workspaces.map((w: { id: string }) => w.id)).not.toContain(alice.workspaceId);
    expect(bobMe.body.workspaces.map((w: { id: string }) => w.id)).not.toContain('__undefined__');

    const wid = alice.workspaceId;
    const attempts: Array<Promise<request.Response>> = [
      authed(app, bob, 'get', `/api/v1/workspaces/${wid}`).expect(404),
      authed(app, bob, 'get', `/api/v1/workspaces/${wid}/usage`).expect(404),
      authed(app, bob, 'get', `/api/v1/workspaces/${wid}/ledger`).expect(404),
      authed(app, bob, 'get', `/api/v1/workspaces/${wid}/members`).expect(404),
      authed(app, bob, 'get', `/api/v1/workspaces/${wid}/subscription`).expect(404),
      authed(app, bob, 'patch', `/api/v1/workspaces/${wid}`).send({ name: '被篡改' }).expect(404),
      authed(app, bob, 'post', `/api/v1/workspaces/${wid}/subscription/checkout`).expect(404),
    ];
    const responses = await Promise.all(attempts);
    for (const response of responses) {
      expect(response.body.error.code).toBe('NOT_FOUND');
      expect(JSON.stringify(response.body)).not.toContain('Alice');
    }

    const stillThere = await authed(app, alice, 'get', `/api/v1/workspaces/${wid}`).expect(200);
    expect(stillThere.body.name).not.toBe('被篡改');
    expect(stillThere.body.role).toBe('OWNER');
  });

  it('新建工作空间、改名、成员列表与订阅信息可用，且各自独立赠送额度', async () => {
    const user = await registerUser(app, { email: uniqueEmail('ws') });
    const created = await authed(app, user, 'post', '/api/v1/workspaces').send({ name: '品牌 A 工作空间' }).expect(201);
    const newId = created.body.id as string;
    expect(created.body).toMatchObject({
      name: '品牌 A 工作空间',
      role: 'OWNER',
      creditsAvailable: 200,
      plan: { code: 'free' },
      subscription: { status: 'ACTIVE' },
    });

    const updated = await authed(app, user, 'patch', `/api/v1/workspaces/${newId}`).send({ name: '品牌 A · 改' }).expect(200);
    expect(updated.body.name).toBe('品牌 A · 改');

    const members = await authed(app, user, 'get', `/api/v1/workspaces/${newId}/members`).expect(200);
    expect(members.body.items).toHaveLength(1);
    expect(members.body.items[0]).toMatchObject({ userId: user.userId, role: 'OWNER', email: user.email });

    const subscription = await authed(app, user, 'get', `/api/v1/workspaces/${newId}/subscription`).expect(200);
    expect(subscription.body).toMatchObject({ paymentEnabled: false, subscription: { plan: { code: 'free' }, status: 'ACTIVE' } });

    const ledger = await authed(app, user, 'get', `/api/v1/workspaces/${newId}/ledger`).expect(200);
    expect(ledger.body.items).toHaveLength(1);
    expect(ledger.body.items[0]).toMatchObject({ type: 'GRANT', amount: 200, balanceAfter: 200 });

    const plans = await request(app.getHttpServer()).get('/api/v1/plans').expect(200);
    expect(plans.body.paymentEnabled).toBe(false);
    expect(plans.body.items.map((p: { code: string }) => p.code)).toEqual(['free', 'creator', 'team']);

    // 支付占位：返回 501，不修改订阅与余额
    const checkout = await authed(app, user, 'post', `/api/v1/workspaces/${newId}/subscription/checkout`).expect(501);
    expect(checkout.body.error.code).toBe('PAYMENT_NOT_CONFIGURED');
    const afterCheckout = await authed(app, user, 'get', `/api/v1/workspaces/${newId}/subscription`).expect(200);
    expect(afterCheckout.body.subscription.plan.code).toBe('free');
    const usage = await authed(app, user, 'get', `/api/v1/workspaces/${newId}/usage`).expect(200);
    expect(usage.body.creditsAvailable).toBe(200);

    // 无效分页游标不泄露信息
    const badCursor = await authed(app, user, 'get', `/api/v1/workspaces/${newId}/ledger?cursor=${crypto.randomUUID()}`).expect(400);
    expect(badCursor.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('资料、导出与注销', () => {
  it('可修改昵称与预设头像，非法头像与空更新被拒绝', async () => {
    const user = await registerUser(app, { email: uniqueEmail('profile') });
    const updated = await authed(app, user, 'patch', '/api/v1/me').send({ nickname: '新昵称', avatarKey: 'ocean' }).expect(200);
    expect(updated.body.user).toMatchObject({ nickname: '新昵称', avatarKey: 'ocean' });

    const me = await authed(app, user, 'get', '/api/v1/auth/me').expect(200);
    expect(me.body.user.avatarKey).toBe('ocean');

    const badAvatar = await authed(app, user, 'patch', '/api/v1/me').send({ avatarKey: 'not-exist' }).expect(400);
    expect(badAvatar.body.error.code).toBe('VALIDATION_ERROR');
    await authed(app, user, 'patch', '/api/v1/me').send({}).expect(400);
  });

  it('数据导出不包含密码哈希、会话令牌哈希或存储密钥', async () => {
    const user = await registerUser(app, { email: uniqueEmail('export') });
    const exported = await authed(app, user, 'post', '/api/v1/me/export').expect(200);
    expect(exported.headers['content-disposition']).toContain('mfaa-account-export.json');
    expect(exported.body.formatVersion).toBe(1);
    expect(exported.body.user.email).toBe(user.email);
    expect(exported.body.creditLedger[0]).toMatchObject({ type: 'GRANT', amount: 200 });

    const raw = JSON.stringify(exported.body);
    expect(raw).not.toContain(user.jar.session);
    expect(raw).not.toContain('passwordHash');
    expect(raw).not.toContain('tokenHash');
    expect(raw).not.toContain('storageKey');
    expect(raw).not.toContain('externalJobIdCiphertext');
  });

  it('注销账户需要正确密码与确认文本；注销后会话失效、无法登录且邮箱被假名化', async () => {
    const user = await registerUser(app, { email: uniqueEmail('delete') });

    const wrongConfirm = await authed(app, user, 'delete', '/api/v1/me').send({ password: 'Test12345!', confirm: '删除' }).expect(400);
    expect(wrongConfirm.body.error.code).toBe('VALIDATION_ERROR');

    const wrongPassword = await authed(app, user, 'delete', '/api/v1/me').send({ password: 'Wrong12345', confirm: '注销账户' }).expect(400);
    expect(wrongPassword.body.error.code).toBe('INVALID_PASSWORD');

    const deleted = await authed(app, user, 'delete', '/api/v1/me').send({ password: 'Test12345!', confirm: '注销账户' }).expect(200);
    expect(deleted.body).toEqual({ deleted: true });

    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookieHeader(user.jar)).expect(401);
    const relogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'Test12345!' })
      .expect(401);
    expect(relogin.body.error.code).toBe('INVALID_CREDENTIALS');

    // 同一邮箱可重新注册（原邮箱已被假名化释放）
    const reRegistered = await registerUser(app, { email: user.email });
    expect(reRegistered.userId).not.toBe(user.userId);
  });
});
