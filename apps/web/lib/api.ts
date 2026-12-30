import type { ApiErrorBody } from '@mfaa/contracts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | null;
  readonly details: unknown;

  constructor(
    message: string,
    options: { status: number; code?: string; requestId?: string | null; details?: unknown },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = options.status;
    this.code = options.code ?? 'UNKNOWN_ERROR';
    this.requestId = options.requestId ?? null;
    this.details = options.details;
  }
}

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const item = part.trim();
    if (item.startsWith(prefix)) {
      try {
        return decodeURIComponent(item.slice(prefix.length));
      } catch {
        return item.slice(prefix.length);
      }
    }
  }
  return null;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

async function parseError(response: Response): Promise<ApiError> {
  let payload: Partial<ApiErrorBody> | null = null;
  try {
    payload = (await response.json()) as Partial<ApiErrorBody>;
  } catch {
    payload = null;
  }
  const error = payload?.error;
  return new ApiError(error?.message ?? `请求失败（${response.status}）`, {
    status: response.status,
    code: error?.code ?? 'UNKNOWN_ERROR',
    requestId: error?.requestId ?? response.headers.get('x-request-id'),
    details: error?.details,
  });
}

/**
 * 统一 API 客户端：
 * - 同源请求 /api/v1/*（开发环境由 Next.js rewrites 转发到 API）
 * - 自动携带 Cookie 与 X-CSRF-Token
 * - 统一解析 { error: { code, message, details, requestId } }
 */
export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers = new Headers(options.headers);

  if (!SAFE_METHODS.has(method)) {
    const csrf = readCookie('mfaa_csrf');
    if (csrf) {
      headers.set('X-CSRF-Token', csrf);
    }
  }

  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.body instanceof FormData) {
      body = options.body;
    } else {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(options.body);
    }
  }

  const response = await fetch(`/api/v1${path}`, {
    method,
    headers,
    body,
    credentials: 'include',
    signal: options.signal,
  });

  if (!response.ok) {
    throw await parseError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export async function apiDownload(
  path: string,
  options: ApiRequestOptions = {},
): Promise<{ blob: Blob; filename: string }> {
  const method = options.method ?? 'GET';
  const headers = new Headers(options.headers);
  if (!SAFE_METHODS.has(method)) {
    const csrf = readCookie('mfaa_csrf');
    if (csrf) {
      headers.set('X-CSRF-Token', csrf);
    }
  }
  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }

  const response = await fetch(`/api/v1${path}`, {
    method,
    headers,
    body,
    credentials: 'include',
    signal: options.signal,
  });
  if (!response.ok) {
    throw await parseError(response);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return { blob: await response.blob(), filename: match?.[1] ?? 'download.json' };
}

export function errorMessage(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error instanceof ApiError || error instanceof Error) {
    return error.message || fallback;
  }
  return fallback;
}
