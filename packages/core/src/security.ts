import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { compare, hash } from 'bcryptjs';

import type { AuditContext, RequestContext } from './config';

const BCRYPT_ROUNDS = 12;

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return compare(password, passwordHash);
}

export function safeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

/**
 * 隐私字段脱敏：IP 不落明文，使用服务端 pepper 做 SHA-256。
 * 同一 IP 在同一部署内可关联，但无法从日志反推原始地址。
 */
export function hashIp(ip: string | undefined | null, pepper: string): string | null {
  if (!ip) {
    return null;
  }
  return sha256Hex(`${pepper}:${ip}`).slice(0, 32);
}

export function normalizeUserAgent(userAgent: string | undefined | null): string | null {
  if (!userAgent) {
    return null;
  }
  return userAgent.trim().slice(0, 255) || null;
}

export function hashDocument(type: string, version: string, statement: string): string {
  return sha256Hex(`${type}:${version}:${statement}`);
}

export function toAuditContext(ctx: RequestContext, pepper: string): AuditContext {
  return {
    ipHash: hashIp(ctx.ip, pepper),
    requestId: ctx.requestId ?? null,
    userAgent: normalizeUserAgent(ctx.userAgent),
  };
}
