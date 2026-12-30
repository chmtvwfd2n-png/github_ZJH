import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError, apiFetch } from './api';

function clearCookies(): void {
  for (const part of document.cookie.split(';')) {
    const name = part.split('=')[0]?.trim();
    if (name) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  clearCookies();
});

describe('apiFetch', () => {
  it('写请求自动携带 X-CSRF-Token、JSON Content-Type 与同源 Cookie 凭据', async () => {
    document.cookie = 'mfaa_csrf=csrf-token-123; path=/';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ user: { nickname: '新昵称' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await apiFetch<{ user: { nickname: string } }>('/me', {
      method: 'PATCH',
      body: { nickname: '新昵称' },
    });

    expect(result.user.nickname).toBe('新昵称');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/me');
    expect(init.method).toBe('PATCH');
    expect(init.credentials).toBe('include');
    const headers = init.headers as Headers;
    expect(headers.get('X-CSRF-Token')).toBe('csrf-token-123');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ nickname: '新昵称' }));
  });

  it('GET 请求不附加 CSRF 头', async () => {
    document.cookie = 'mfaa_csrf=csrf-token-123; path=/';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/auth/me');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Headers;
    expect(headers.get('X-CSRF-Token')).toBeNull();
    expect(init.method).toBe('GET');
  });

  it('把统一错误结构解析为 ApiError，保留 code 与 requestId', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: 'INVALID_PASSWORD', message: '当前密码不正确', requestId: 'req-1', details: [{ path: 'password' }] },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const error = await apiFetch('/me', { method: 'DELETE', body: {} }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'INVALID_PASSWORD',
      message: '当前密码不正确',
      requestId: 'req-1',
    });
  });

  it('非 JSON 错误响应时回退为状态码提示', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Bad Gateway', { status: 502 })));

    await expect(apiFetch('/auth/me')).rejects.toMatchObject({
      status: 502,
      message: '请求失败（502）',
      code: 'UNKNOWN_ERROR',
    });
  });
});
