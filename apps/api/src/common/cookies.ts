import { generateOpaqueToken } from '@mfaa/core';
import type { FastifyReply } from 'fastify';

import type { AppConfig } from '../config';
import { CSRF_COOKIE, SESSION_COOKIE, type AuthenticatedRequest } from './http';

type CookieConfig = Pick<AppConfig, 'sessionTtlDays' | 'secureCookies'>;

function maxAgeSeconds(config: CookieConfig): number {
  return config.sessionTtlDays * 24 * 60 * 60;
}

/** 登录/注册成功后下发会话 Cookie（httpOnly）与 CSRF Cookie（前端可读，用于 double-submit）。 */
export function setAuthCookies(reply: FastifyReply, sessionToken: string, config: CookieConfig): void {
  reply.setCookie(SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.secureCookies,
    path: '/',
    maxAge: maxAgeSeconds(config),
  });
  reply.setCookie(CSRF_COOKIE, generateOpaqueToken(24), {
    httpOnly: false,
    sameSite: 'lax',
    secure: config.secureCookies,
    path: '/',
    maxAge: maxAgeSeconds(config),
  });
}

export function clearAuthCookies(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  reply.clearCookie(CSRF_COOKIE, { path: '/' });
}

export function ensureCsrfCookie(request: AuthenticatedRequest, reply: FastifyReply, config: CookieConfig): void {
  if (!request.cookies?.[CSRF_COOKIE]) {
    reply.setCookie(CSRF_COOKIE, generateOpaqueToken(24), {
      httpOnly: false,
      sameSite: 'lax',
      secure: config.secureCookies,
      path: '/',
      maxAge: maxAgeSeconds(config),
    });
  }
}
