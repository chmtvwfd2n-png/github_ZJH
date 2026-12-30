import { ERROR_CODES, type ErrorCode } from '@mfaa/contracts';

/**
 * 业务错误：由 API 层 ExceptionFilter 统一转换为
 * { error: { code, message, details?, requestId } } 响应。
 */
export class AppError extends Error {
  readonly code: ErrorCode | string;
  readonly status: number;
  readonly details: unknown;

  constructor(code: ErrorCode | string, status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export const errors = {
  validation: (message = '请求参数不合法', details?: unknown) =>
    new AppError(ERROR_CODES.VALIDATION_ERROR, 400, message, details),
  unauthenticated: (message = '请先登录') => new AppError(ERROR_CODES.UNAUTHENTICATED, 401, message),
  forbidden: (message = '没有权限执行该操作') => new AppError(ERROR_CODES.FORBIDDEN, 403, message),
  notFound: (message = '资源不存在') => new AppError(ERROR_CODES.NOT_FOUND, 404, message),
  conflict: (code: ErrorCode, message: string) => new AppError(code, 409, message),
} as const;
