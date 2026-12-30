import { describe, expect, it } from 'vitest';

import {
  generateOpaqueToken,
  hashDocument,
  hashIp,
  hashPassword,
  normalizeUserAgent,
  safeEqualString,
  sha256Hex,
  verifyPassword,
} from './security';

describe('安全工具', () => {
  it('密码哈希可校验且不保存明文', async () => {
    const hash = await hashPassword('Demo12345!');
    expect(hash).not.toContain('Demo12345!');
    await expect(verifyPassword('Demo12345!', hash)).resolves.toBe(true);
    await expect(verifyPassword('Wrong12345', hash)).resolves.toBe(false);
  });

  it('会话令牌随机且哈希稳定', () => {
    const a = generateOpaqueToken();
    const b = generateOpaqueToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(40);
    expect(sha256Hex(a)).toBe(sha256Hex(a));
    expect(sha256Hex(a)).not.toBe(a);
  });

  it('IP 哈希依赖 pepper，无法通过更换 pepper 关联', () => {
    const first = hashIp('127.0.0.1', 'pepper-a');
    const second = hashIp('127.0.0.1', 'pepper-a');
    const third = hashIp('127.0.0.1', 'pepper-b');
    expect(first).toBe(second);
    expect(first).not.toBe(third);
    expect(first).not.toContain('127.0.0.1');
    expect(hashIp(undefined, 'pepper-a')).toBeNull();
  });

  it('常量时间比较与 UA 截断', () => {
    expect(safeEqualString('abc', 'abc')).toBe(true);
    expect(safeEqualString('abc', 'abd')).toBe(false);
    expect(safeEqualString('abc', 'abcd')).toBe(false);
    expect(normalizeUserAgent(`  ${'x'.repeat(400)}  `)?.length).toBe(255);
    expect(normalizeUserAgent('')).toBeNull();
  });

  it('文档哈希包含类型与版本', () => {
    expect(hashDocument('TERMS', 'v1', 's')).not.toBe(hashDocument('PRIVACY', 'v1', 's'));
    expect(hashDocument('TERMS', 'v1', 's')).not.toBe(hashDocument('TERMS', 'v2', 's'));
  });
});
