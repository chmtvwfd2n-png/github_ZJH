import { apiDownload } from '@/lib/api';

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 导出当前账户数据（JSON），由后端记录审计日志；导出内容不含密码/令牌/存储密钥。 */
export async function exportAccountData(): Promise<void> {
  const { blob, filename } = await apiDownload('/me/export', { method: 'POST' });
  saveBlob(blob, filename);
}
