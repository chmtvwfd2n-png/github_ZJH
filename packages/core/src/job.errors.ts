/** 任务级错误码（写入 GenerationJob.errorCode / ProviderInvocation.errorCode，不是 HTTP 错误码）。 */
export const JOB_ERROR_CODES = {
  TIMEOUT: 'JOB_TIMEOUT',
  HANDLER_NOT_FOUND: 'JOB_HANDLER_NOT_FOUND',
  INTERNAL: 'JOB_FAILED',
  QUEUE_SUBMIT_FAILED: 'QUEUE_SUBMIT_FAILED',
} as const;

/** 可重试错误：Worker 会按 maxAttempts 自动重新排队（不重复扣费），耗尽后失败并退款。 */
export class JobRetryableError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'JobRetryableError';
    this.code = code;
  }
}

/** 永久错误：不自动重试，立即失败并退款。 */
export class JobPermanentError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'JobPermanentError';
    this.code = code;
  }
}

export function isJobRetryableError(error: unknown): error is JobRetryableError {
  return error instanceof JobRetryableError;
}

export function isJobPermanentError(error: unknown): error is JobPermanentError {
  return error instanceof JobPermanentError;
}
