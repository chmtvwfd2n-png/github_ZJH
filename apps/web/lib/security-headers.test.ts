import { describe, expect, it } from 'vitest';

import {
  WEB_HSTS_VALUE,
  WEB_PERMISSIONS_POLICY,
  buildWebContentSecurityPolicy,
  buildWebSecurityHeaders,
} from '../security-headers.mjs';

describe('Web 安全响应头（next.config.mjs headers()）', () => {
  it('生产 CSP：同源默认，内联脚本/样式允许，禁止 eval、插件、被嵌入与跨源表单', () => {
    const csp = buildWebContentSecurityPolicy({ production: true });
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain('ws:');
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).toContain("font-src 'self' data:");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('开发 CSP：额外允许 React Refresh / HMR 所需的 eval 与 ws 连接', () => {
    const csp = buildWebContentSecurityPolicy({ production: false });
    expect(csp).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(csp).toContain("connect-src 'self' ws: wss:");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('生产响应头包含 CSP、nosniff、X-Frame-Options、Referrer-Policy、Permissions-Policy、COOP 与 HSTS', () => {
    const headers = buildWebSecurityHeaders({ production: true });
    const map = Object.fromEntries(headers.map((item) => [item.key, item.value]));
    expect(map['Content-Security-Policy']).toBe(buildWebContentSecurityPolicy({ production: true }));
    expect(map['X-Content-Type-Options']).toBe('nosniff');
    expect(map['X-Frame-Options']).toBe('DENY');
    expect(map['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(map['Permissions-Policy']).toBe(WEB_PERMISSIONS_POLICY);
    expect(map['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(map['X-DNS-Prefetch-Control']).toBe('off');
    expect(map['Strict-Transport-Security']).toBe(WEB_HSTS_VALUE);
  });

  it('开发响应头不包含 HSTS，其余安全头保持一致', () => {
    const headers = buildWebSecurityHeaders({ production: false });
    const map = Object.fromEntries(headers.map((item) => [item.key, item.value]));
    expect(map['Strict-Transport-Security']).toBeUndefined();
    expect(map['Content-Security-Policy']).toBe(buildWebContentSecurityPolicy({ production: false }));
    expect(map['X-Content-Type-Options']).toBe('nosniff');
    expect(map['X-Frame-Options']).toBe('DENY');
  });
});
