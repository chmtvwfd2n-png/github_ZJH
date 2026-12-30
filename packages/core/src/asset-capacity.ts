import { ERROR_CODES } from '@mfaa/contracts';

import type { DbClient } from './audit';
import { AppError, errors } from './errors';

export interface AssetCapacityPolicy {
  maxAssetsPerWorkspace: number;
}

function formatMegabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
}

/**
 * 校验工作空间的素材数量上限与存储空间配额（素材上传与“保存生成结果到素材”共用）。
 * 抛出 ASSET_LIMIT_EXCEEDED / STORAGE_QUOTA_EXCEEDED；工作空间不存在返回 NOT_FOUND。
 */
export async function assertWorkspaceAssetCapacity(
  db: DbClient,
  workspaceId: string,
  incomingBytes: number,
  policy: AssetCapacityPolicy,
): Promise<void> {
  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: { storageQuotaMb: true },
  });
  if (!workspace) {
    throw errors.notFound('工作空间不存在');
  }
  const [count, aggregate] = await Promise.all([
    db.asset.count({ where: { workspaceId, deletedAt: null } }),
    db.asset.aggregate({ where: { workspaceId, deletedAt: null }, _sum: { sizeBytes: true } }),
  ]);
  if (count >= policy.maxAssetsPerWorkspace) {
    throw new AppError(
      ERROR_CODES.ASSET_LIMIT_EXCEEDED,
      400,
      `素材数量已达上限（${policy.maxAssetsPerWorkspace} 个），请先删除不再需要的素材`,
    );
  }
  const quotaBytes = workspace.storageQuotaMb * 1024 * 1024;
  const usedBytes = aggregate._sum.sizeBytes ?? 0;
  if (usedBytes + incomingBytes > quotaBytes) {
    throw new AppError(
      ERROR_CODES.STORAGE_QUOTA_EXCEEDED,
      413,
      `存储空间不足：本次需要 ${formatMegabytes(incomingBytes)}，当前仅剩 ${formatMegabytes(Math.max(0, quotaBytes - usedBytes))}`,
    );
  }
}
