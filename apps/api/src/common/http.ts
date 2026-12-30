import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { RequestContext } from '@mfaa/core';
import type { Session, User } from '@mfaa/db';
import type { FastifyRequest } from 'fastify';

export const IS_PUBLIC_KEY = 'mfaa:isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const SESSION_COOKIE = 'mfaa_session';
export const CSRF_COOKIE = 'mfaa_csrf';

export interface AuthContextData {
  user: User;
  session: Session;
  token: string;
}

export interface AuthenticatedRequest extends FastifyRequest {
  auth?: AuthContextData;
}

export function extractSessionToken(req: FastifyRequest): string | undefined {
  const cookies = (req as AuthenticatedRequest).cookies;
  const cookieToken = cookies?.[SESSION_COOKIE];
  if (cookieToken) {
    return cookieToken;
  }
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    return header.slice('Bearer '.length).trim() || undefined;
  }
  return undefined;
}

export const CurrentAuth = createParamDecorator((_data: unknown, context: ExecutionContext): AuthContextData => {
  const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!request.auth) {
    throw new Error('CurrentAuth used on a public route');
  }
  return request.auth;
});

export const RequestCtx = createParamDecorator((_data: unknown, context: ExecutionContext): RequestContext => {
  const request = context.switchToHttp().getRequest<FastifyRequest>();
  const rawAgent = request.headers['user-agent'];
  return {
    ip: request.ip,
    userAgent: typeof rawAgent === 'string' ? rawAgent : undefined,
    requestId: request.id ? String(request.id) : undefined,
  };
});
