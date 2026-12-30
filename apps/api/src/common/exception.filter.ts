import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ERROR_CODES, type ErrorCode } from '@mfaa/contracts';
import { isAppError } from '@mfaa/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return ERROR_CODES.BAD_REQUEST;
    case 401:
      return ERROR_CODES.UNAUTHENTICATED;
    case 403:
      return ERROR_CODES.FORBIDDEN;
    case 404:
      return ERROR_CODES.NOT_FOUND;
    case 429:
      return ERROR_CODES.RATE_LIMITED;
    default:
      return ERROR_CODES.INTERNAL_ERROR;
  }
}

function messageForStatus(status: number): string {
  switch (status) {
    case 400:
      return '请求参数格式不正确';
    case 401:
      return '请先登录';
    case 403:
      return '没有权限执行该操作';
    case 404:
      return '接口或资源不存在';
    case 429:
      return '操作过于频繁，请稍后重试';
    default:
      return '服务器开小差了，请稍后重试';
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();
    const requestId = String(request.id ?? '');

    let status = 500;
    let code: string = ERROR_CODES.INTERNAL_ERROR;
    let message = '服务器开小差了，请稍后重试';
    let details: unknown;

    if (isAppError(exception)) {
      status = exception.status;
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof ZodError) {
      status = 400;
      code = ERROR_CODES.VALIDATION_ERROR;
      message = '请求参数不合法';
      details = exception.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = codeForStatus(status);
      const response = exception.getResponse();
      if (typeof response === 'string') {
        message = response;
      } else if (typeof response === 'object' && response !== null && 'message' in response) {
        const raw = (response as { message?: unknown }).message;
        if (typeof raw === 'string') {
          message = raw;
        } else if (Array.isArray(raw)) {
          message = raw.filter((item): item is string => typeof item === 'string').join('；') || messageForStatus(status);
        }
      } else {
        message = messageForStatus(status);
      }
    } else {
      this.logger.error(
        JSON.stringify({
          event: 'http.unhandled_error',
          requestId,
          method: request.method,
          path: String(request.url).split('?')[0],
          error: exception instanceof Error ? exception.message : String(exception),
        }),
      );
    }

    if (reply.sent) {
      return;
    }

    reply.status(status).send({
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
        requestId,
      },
    });
  }
}
