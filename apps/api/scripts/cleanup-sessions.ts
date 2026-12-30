// 会话历史清理命令行：pnpm sessions:cleanup [--dry-run] [--keep=N]
// 删除已撤销 / 已过期的会话记录，并把每个用户仍然有效的会话限制在最近 N 条（默认 50，与 /auth/sessions 的展示上限一致）。
// 仅操作 Session 表；默认读取仓库根目录 .env（已存在的环境变量优先，不覆盖）。
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanupSessions, SESSION_CLEANUP_DEFAULT_KEEP_ACTIVE } from '@mfaa/core';
import { configureSqliteConnection, PrismaClient } from '@mfaa/db';
import { config } from 'dotenv';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(scriptDir, '../../../.env');
if (existsSync(envPath)) {
  config({ path: envPath, override: false, quiet: true });
}

function parseArgs(argv: string[]): { dryRun: boolean; keep: number } {
  let dryRun = false;
  let keep = SESSION_CLEANUP_DEFAULT_KEEP_ACTIVE;
  for (const arg of argv) {
    if (arg === '--') {
      continue;
    }
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg.startsWith('--keep=')) {
      const value = Number(arg.slice('--keep='.length));
      if (!Number.isInteger(value) || value < 1) {
        console.error(`[sessions:cleanup] --keep 必须是 ≥1 的整数，收到：${arg}`);
        process.exit(2);
      }
      keep = value;
      continue;
    }
    console.error(`[sessions:cleanup] 未知参数：${arg}（用法：pnpm sessions:cleanup [--dry-run] [--keep=N]）`);
    process.exit(2);
  }
  return { dryRun, keep };
}

async function main(): Promise<void> {
  const { dryRun, keep } = parseArgs(process.argv.slice(2));
  const prisma = new PrismaClient();
  try {
    await configureSqliteConnection(prisma);
    const result = await cleanupSessions(prisma, { keepActivePerUser: keep, dryRun });
    const summary = result.dryRun
      ? `统计（未删除）：已撤销 ${result.revoked}、已过期 ${result.expired}、超出每用户保留上限 ${result.keepActivePerUser} 的旧有效会话 ${result.overflow}，合计 ${result.total}`
      : `已删除 ${result.deleted} 条：已撤销 ${result.revoked}、已过期 ${result.expired}、超出每用户保留上限 ${result.keepActivePerUser} 的旧有效会话 ${result.overflow}，合计 ${result.total}`;
    console.log(`[sessions:cleanup] ${summary}；dryRun=${result.dryRun}`);
    if (result.overflowUsers.length > 0) {
      console.log(
        `[sessions:cleanup] 超出保留上限的用户 ${result.overflowUsers.length} 个：${result.overflowUsers
          .map((item) => `${item.userId.slice(0, 8)}… 有效 ${item.active} / 清理 ${item.removed}`)
          .join('，')}`,
      );
    }
    if (result.dryRun && result.total > 0) {
      console.log('[sessions:cleanup] 去掉 --dry-run 后再次运行即可实际删除（仅删除 Session 表记录，不影响其他数据）');
    }
    if (!result.dryRun && result.deleted !== result.total) {
      console.error(`[sessions:cleanup] 警告：预期删除 ${result.total} 条，实际删除 ${result.deleted} 条`);
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('[sessions:cleanup] 失败：', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
